// Carátulas reales y búsqueda online.
//
// Sin configurar nada: TVmaze (series) e iTunes (películas) — APIs públicas sin
// clave y con CORS — resuelven las carátulas de tu biblioteca al abrir la app.
// Con una API key gratuita de TMDB (themoviedb.org) el buscador pasa además a
// ser online y global, con sinopsis en español.
// Todo se cachea en localStorage; sin conexión la app funciona igual con los
// pósteres de degradado.

import { countryScope, dataCountry, getAlso, getCountry, speaksSpanish, titlesAre } from "./country.js";

const POSTER_CACHE = "butaca:posters:v1";
export const TMDB_KEY = "butaca:tmdb-key";

// con año: dos pelis pueden compartir título (remakes tipo «Desafío total»)
export const posterKey = (it) => `${it.type}:${it.title}:${it.year || ""}`;

export function loadPosterCache() {
  try { return JSON.parse(localStorage.getItem(POSTER_CACHE)) || {}; } catch { return {}; }
}
function savePosterCache(cache) {
  try { localStorage.setItem(POSTER_CACHE, JSON.stringify(cache)); } catch { /* sin hueco */ }
}

// Clave integrada en el build (APK de la tienda): la app funciona sin configurar
// nada; si el usuario guarda la suya en Stats, la suya manda.
const BUILT_IN_KEY = typeof __BUTACA_TMDB_KEY__ !== "undefined" ? __BUTACA_TMDB_KEY__ : "";

// ¿El build trae clave de serie? (APK/AAB de la tienda). Si es así, la app funciona
// desde el primer momento y no hay nada que configurar: la UI de la clave se oculta.
export const hasBuiltInKey = !!BUILT_IN_KEY;

/** ¿El usuario ha guardado una clave propia? (manda sobre la integrada) */
export function hasOwnTmdbKey() {
  try { return !!localStorage.getItem(TMDB_KEY); } catch { return false; }
}

export function loadTmdbKey() {
  try { return localStorage.getItem(TMDB_KEY) || BUILT_IN_KEY; } catch { return BUILT_IN_KEY; }
}
export function saveTmdbKey(key) {
  try { localStorage.setItem(TMDB_KEY, key); } catch { /* sin hueco */ }
}

/* Las cachés comparten localStorage con la videoteca (unos 5-10 MB en Android).
   Antes solo se añadían entradas, nunca se quitaban: con uso diario crecían unos
   3 MB al año y, en unos años, la videoteca dejaría de caber y de guardarse sin
   avisar. Ahora cada escritura tira lo caducado, y si aun así no cabe, la caché
   se borra entera: una caché nunca vale más que tu videoteca. */
function saveCache(key, cache, ttl) {
  const now = Date.now();
  for (const k of Object.keys(cache)) if (!(now - cache[k]?.ts < ttl)) delete cache[k];
  try { localStorage.setItem(key, JSON.stringify(cache)); }
  catch { try { localStorage.removeItem(key); } catch { /* nada */ } }
}

/** Borra todo lo prescindible de localStorage. App lo llama si guardar la
    videoteca falla por falta de espacio, y reintenta. */
export function freeCacheSpace() {
  for (const k of [EXTRAS_CACHE, SEASON_DATES_CACHE, TVCHECK, POSTER_CACHE, NEWS_CACHE, AIRING_CACHE, TITLES_CACHE]) {
    try { localStorage.removeItem(k); } catch { /* nada */ }
  }
}

async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function posterFromTmdb(item, apiKey) {
  const kind = item.type === "series" ? "tv" : "movie";
  const q = new URLSearchParams({ api_key: apiKey, language: "es-ES", query: item.title });
  if (item.year && kind === "movie") q.set("year", item.year);
  const j = await getJSON(`https://api.themoviedb.org/3/search/${kind}?${q}`);
  const path = j.results?.[0]?.poster_path;
  return path ? `https://image.tmdb.org/t/p/w342${path}` : null;
}

async function posterFromTvmaze(item) {
  const j = await getJSON(`https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(item.title)}`);
  return j?.image?.medium || null;
}

async function posterFromItunes(item) {
  const q = new URLSearchParams({ term: item.title, entity: "movie", country: titlesAre(), limit: "3" });
  const j = await getJSON(`https://itunes.apple.com/search?${q}`);
  const hit =
    j.results?.find((r) => item.year && Math.abs(new Date(r.releaseDate).getFullYear() - item.year) <= 1) ||
    j.results?.[0];
  return hit?.artworkUrl100?.replace("100x100", "342x342") || null;
}

/** Resuelve carátulas que falten y va notificando con el cache actualizado. */
export async function enrichPosters(items, apiKey, onUpdate) {
  const cache = loadPosterCache();
  const missing = items.filter((it) => !it.img && !(posterKey(it) in cache));
  if (missing.length === 0) return;
  for (const it of missing) {
    try {
      let url = null;
      if (apiKey) url = await posterFromTmdb(it, apiKey);
      if (!url) url = it.type === "series" ? await posterFromTvmaze(it) : await posterFromItunes(it);
      cache[posterKey(it)] = url; // también null: «buscado, sin resultado»
      savePosterCache(cache);
      onUpdate({ ...cache });
    } catch {
      // Sin red o API caída: no cacheamos, se reintenta en la próxima apertura.
    }
  }
}

/* ---------- búsqueda online con TMDB (opcional, con API key) ---------- */

const mapTmdbResult = (r) => ({
  tmdbId: r.id,
  type: r.media_type === "tv" ? "series" : "movie",
  title: r.media_type === "tv" ? r.name : r.title,
  year: parseInt((r.first_air_date || r.release_date || "").slice(0, 4)) || "",
  genre: r.media_type === "tv" ? "Serie · TMDB" : "Película · TMDB",
  synopsis: r.overview || "",
  released: r.first_air_date || r.release_date || undefined,
  tmdbRating: r.vote_average ? Math.round(r.vote_average * 10) / 10 : undefined, // nota media de TMDB (0–10)
  img: r.poster_path ? `https://image.tmdb.org/t/p/w342${r.poster_path}` : undefined,
  poster: { from: "#3b4863", to: "#0b0e16", emoji: r.media_type === "tv" ? "📺" : "🎬" },
});

/* ---------- cómo se llaman las cosas en Latinoamérica ----------
   «En Latinoamérica no les gustan los títulos españoles… echa tanto para atrás como las
   fechas» (el usuario). TMDB los guarda aparte (es-MX) y NO rellena uno con otro: si falta
   el de allí devuelve el original y la sinopsis vacía. Por eso, fuera de España, las listas
   se piden en los dos y se casan aquí. Orden: el latinoamericano; si no hay, el original
   cuando es inglés o español (mejor «Home Alone» que «Solo en casa»); y solo si está en
   francés, coreano…, el de España, que al menos se entiende. */
const OWN_WORDS = ["en", "es"];

function latinListed(mx, es) {
  if (!mx || !es) return mx || es;
  const name = es.title !== undefined ? "title" : "name";
  // tiene ficha para Latinoamérica (y no es la de España repetida): su título es el bueno
  const translated = !!mx.overview && mx.overview !== es.overview;
  return {
    ...es,
    [name]: translated || OWN_WORDS.includes(es.original_language) ? mx[name] : es[name],
    overview: mx.overview || es.overview,
    poster_path: mx.poster_path || es.poster_path,
    sure: translated, // título confirmado: no hace falta mirar su ficha
  };
}

/** Los resultados de una lista de TMDB, con títulos, sinopsis y carátulas de tu español. */
async function listed(path, apiKey, params = {}, get = plainGet) {
  const spain = get(path, apiKey, { language: "es-ES", ...params });
  if (titlesAre() === "ES") return (await spain).results || [];
  const [es, mx] = await Promise.all([spain, get(path, apiKey, { language: "es-MX", ...params }).catch(() => null)]);
  const keyOf = (r) => `${r.media_type || ""}${r.id}`;
  const twin = new Map((es.results || []).map((r) => [keyOf(r), r]));
  const out = (mx?.results || []).map((r) => latinListed(r, twin.get(keyOf(r))));
  const have = new Set(out.map(keyOf));
  // los que en la de allí han caído en otra página («El diablo viste de Prada 2»): uno a uno
  const alone = (es.results || []).filter((r) => !have.has(keyOf(r)));
  const found = await Promise.all(alone.map((r, i) => {
    const kind = r.media_type || (/tv/.test(path) ? "tv" : "movie");
    if (!out.length || i >= 8 || kind === "person") return r;
    return get(`${kind}/${r.id}`, apiKey, { language: "es-MX" })
      .then((s) => latinListed({ ...r, ...(kind === "tv" ? { name: s.name } : { title: s.title }), overview: s.overview, poster_path: s.poster_path }, r)).catch(() => r);
  }));
  return [...out, ...found];
}
const plainGet = (path, apiKey, params) => getJSON(`https://api.themoviedb.org/3/${path}?${new URLSearchParams({ api_key: apiKey, ...params })}`);

/** Lo que hay que añadir a una ficha para saber cómo se llama allí. "" en España y cuando ya
    se sabe (`sure`): las traducciones pesan, y hay quien va con los datos justos. */
const titleParts = (sure = false) => (titlesAre() === "ES" || sure ? "" : ",translations,alternative_titles");

/** El título de una ficha (con `titleParts`) en tu país; si no lo hay, `spain`. Primero el de
    tu país exacto, luego el de México y el de otro español de América; después, los títulos
    alternativos apuntados para esos países. */
function latinTitleOf(j, spain = "") {
  const original = j.original_title || j.original_name || "";
  const ok = (t) => (t && !OTHER_SCRIPT.test(t) ? t : "");
  const country = getCountry();
  const sheets = (j.translations?.translations || []).filter((x) => x.iso_639_1 === "es" && x.iso_3166_1 !== "ES");
  // TMDB deja el título en blanco cuando allí se llama como el original
  const said = (x) => x && (ok(x.data?.title || x.data?.name) || (x.data?.overview ? ok(original) : ""));
  const others = (j.alternative_titles?.titles || j.alternative_titles?.results || [])
    .filter((x) => ok(x.title) && !/roman|work|tv|dvd|video|short|abbr|season|temporada/i.test(x.type || ""));
  const also = (c) => others.find((x) => x.iso_3166_1 === c)?.title;
  return said(sheets.find((x) => x.iso_3166_1 === country)) || said(sheets.find((x) => x.iso_3166_1 === "MX"))
    || sheets.map(said).find(Boolean)
    // (los de EE. UU. son en inglés: «Luca Guadagnino's Artificial»)
    || [["US", "PR"].includes(country) || !speaksSpanish(country) ? "MX" : country, "MX", "AR", "CO", "CL", "PE"].map(also).find(Boolean)
    || (OWN_WORDS.includes(j.original_language) ? ok(original) : "") || spain;
}
/** La sinopsis en el español de allí ("" si no la hay). */
const latinSynopsisOf = (j) => (j.translations?.translations || [])
  .filter((x) => x.iso_639_1 === "es" && x.iso_3166_1 !== "ES" && x.data?.overview)
  .sort((a, b) => (b.iso_3166_1 === getCountry()) - (a.iso_3166_1 === getCountry()) || (b.iso_3166_1 === "MX") - (a.iso_3166_1 === "MX"))[0]?.data.overview || "";

export async function searchTmdb(query, apiKey) {
  const results = await listed("search/multi", apiKey, { query, include_adult: "false" });
  return readableCards(results
    .filter((r) => r.media_type === "movie" || r.media_type === "tv")
    .slice(0, 12)
    .map(mapTmdbResult), apiKey, { texts: false });
}

/** Candidatos para «Descubrir»: lo más visto de la semana en TMDB. */
export async function fetchTrending(apiKey, page = 1) {
  return (await listed("trending/all/week", apiKey, { page: String(page) }))
    .filter((r) => r.media_type === "movie" || r.media_type === "tv")
    .map(mapTmdbResult);
}

/** Joyas de otras décadas para intercalar en «Descubrir»: pelis populares de
    TRES épocas distintas al azar, en rueda — dos clásicas seguidas nunca son de
    la misma década (mínimo de votos para no sacar morralla). */
const ERAS = [[1950, 1969], [1970, 1979], [1980, 1989], [1990, 1999], [2000, 2009], [2010, 2019]];

export async function fetchClassics(apiKey, page = 1) {
  const eras = [...ERAS].sort(() => Math.random() - 0.5).slice(0, 3);
  const batches = await Promise.all(eras.map(async ([from, to]) => {
    try {
      const results = await listed("discover/movie", apiKey, {
        sort_by: "popularity.desc", include_adult: "false",
        "primary_release_date.gte": `${from}-01-01`, "primary_release_date.lte": `${to}-12-31`,
        "vote_count.gte": "300", page: String(page),
      });
      return results.map((r) => mapTmdbResult({ ...r, media_type: "movie" }));
    } catch { return []; /* esa época sin red: seguimos con las otras */ }
  }));
  const out = [];
  const longest = Math.max(...batches.map((b) => b.length));
  for (let i = 0; i < longest; i++)
    for (const b of batches) if (b[i]) out.push(b[i]);
  return out;
}

/** Rejilla de «¿Qué has visto ya?» (primeros pasos): lo más votado de siempre —lo
    que casi todo el mundo ha visto—, mezclado con lo que se ve estos días y con
    títulos en español. Sin repetidos y solo con carátula. Página a página. */
export async function fetchStarterPicks(type, apiKey, page = 1) {
  const kind = type === "series" ? "tv" : "movie";
  const get = (path, extra = {}) =>
    listed(path, apiKey, { include_adult: "false", page: String(page), ...extra })
      .then((results) => results.map((r) => mapTmdbResult({ ...r, media_type: kind })))
      .catch(() => []); // una fuente caída no tumba las otras
  const [always, now, spanish] = await Promise.all([
    get(`discover/${kind}`, { sort_by: "vote_count.desc" }),
    get(`trending/${kind}/week`),
    get(`discover/${kind}`, { sort_by: "vote_count.desc", with_original_language: "es" }),
  ]);
  // en rueda: una de siempre, una de ahora, otra de siempre, una en español
  const wheel = [always, now, always, spanish];
  const out = [];
  const seen = new Set();
  while (wheel.some((src) => src.length)) {
    for (const src of wheel) {
      let r = src.shift();
      while (r && (seen.has(r.tmdbId) || !r.img)) r = src.shift(); // repetida o sin carátula
      if (r) { seen.add(r.tmdbId); out.push(r); }
    }
  }
  return readableCards(out, apiKey, { texts: false }); // («किंग» → «King»)
}

/* TMDB, en español, deja en inglés los géneros propios de las series. */
const GENRES_ES = {
  "Action & Adventure": "Acción y aventura", "Sci-Fi & Fantasy": "Ciencia ficción y fantasía",
  "War & Politics": "Bélica y política", Kids: "Infantil", News: "Noticias", Reality: "Telerrealidad",
  Soap: "Telenovela", Talk: "Entrevistas",
};
/** «Sci-Fi & Fantasy · Misterio» → «Ciencia ficción y fantasía · Misterio» */
export const genreES = (text) => String(text).split(" · ").map((g) => GENRES_ES[g] || g).join(" · ");

/** Completa un resultado de TMDB antes de añadirlo: temporadas/duración y géneros reales. */
export async function hydrateTmdbItem(result, apiKey) {
  const latin = titlesAre() === "MX";
  const q = new URLSearchParams({ api_key: apiKey, language: "es-ES", ...(latin ? { append_to_response: titleParts().slice(1) } : {}) });
  /* `tl`: en qué español está el título guardado (sin él, el de España): ver localTitles */
  const words = (j) => (latin ? { title: latinTitleOf(j, result.title), synopsis: latinSynopsisOf(j) || result.synopsis, tl: "MX" } : {});
  if (result.type === "series") {
    const j = await getJSON(`https://api.themoviedb.org/3/tv/${result.tmdbId}?${q}`);
    const seasons = (j.seasons || [])
      .filter((s) => s.season_number > 0 && s.episode_count > 0)
      .map((s) => ({ eps: s.episode_count, watched: 0 }));
    const genre = (j.genres || []).slice(0, 2).map((g) => genreES(g.name)).join(" · ");
    const local = { ...result, ...words(j) };
    const title = await readableTitle("tv", result.tmdbId, local.title, apiKey);
    return { ...local, title, genre: genre || result.genre, seasons: seasons.length ? seasons : [{ eps: 8, watched: 0 }] };
  }
  const j = await getJSON(`https://api.themoviedb.org/3/movie/${result.tmdbId}?${q}`);
  const genre = (j.genres || []).slice(0, 2).map((g) => genreES(g.name)).join(" · ");
  const local = { ...result, ...words(j) };
  const title = await readableTitle("movie", result.tmdbId, local.title, apiKey);
  return { ...local, title, genre: genre || result.genre, runtime: j.runtime || undefined };
}

/* ---------- extras de ficha: plataformas, reparto, dirección y tráiler ---------- */

const EXTRAS_CACHE = "butaca:extras:v1";
const EXTRAS_V = 2; // súbelo al añadir un dato a fetchExtras. 2: nombres y sinopsis legibles

/** Todo en UNA llamada (append_to_response): plataformas de suscripción en tu país
    (datos de JustWatch), reparto, dirección/creadores y tráiler de YouTube
    (preferencia: tráiler en español). Caché de 7 días por título. */
export async function fetchExtras(item, apiKey) {
  if (!apiKey || !item.tmdbId) return null;
  let cache;
  try { cache = JSON.parse(localStorage.getItem(EXTRAS_CACHE)) || {}; } catch { cache = {}; }
  const k = `${item.type}:${item.tmdbId}`;
  const scope = countryScope();
  const hit = cache[k];
  // (las guardadas por una versión con menos datos se vuelven a pedir; las de una serie que sigue en marcha duran un día: el próximo capítulo cambia)
  const fresh = item.type === "series" && !hit?.data.air?.ended ? 864e5 : 7 * 864e5;
  if (hit && Date.now() - hit.ts < fresh && hit.data.v === EXTRAS_V && (hit.data.c || "ES") === scope) return hit.data;
  const kind = item.type === "series" ? "tv" : "movie";
  const q = new URLSearchParams({
    api_key: apiKey, language: "es-ES",
    append_to_response: `videos,credits,watch/providers,reviews${titleParts()}`,
    include_video_language: titlesAre() === "MX" ? "es-MX,es,en" : "es,en", // con «es» a secas no vienen los doblados allí
  });
  const j = await getJSON(`https://api.themoviedb.org/3/${kind}/${item.tmdbId}?${q}`);
  const seeIn = (c) => platforms(j["watch/providers"]?.results?.[dataCountry(c)]?.flatrate).slice(0, 4);
  const providers = seeIn(getCountry());
  const also = getAlso() ? { code: getAlso(), providers: seeIn(getAlso()).filter((n) => !providers.includes(n)) } : null; // lo que añade el país que has sumado
  let actors = (j.credits?.cast || []).slice(0, 4);
  let makers = kind === "tv" ? j.created_by || [] : (j.credits?.crew || []).filter((p) => p.job === "Director");
  let text = { synopsis: (titleParts() && latinSynopsisOf(j)) || j.overview || "" };
  // nombres en coreano, chino… o sin sinopsis: se completan con la ficha en inglés
  const odd = (p) => OTHER_SCRIPT.test(p.name || "");
  if (!text.synopsis || actors.some(odd) || makers.some(odd)) {
    try {
      const en = await foreignSheet(kind, item.tmdbId, apiKey, ",credits");
      const names = new Map([...(en.credits?.cast || []), ...(en.credits?.crew || []), ...(en.created_by || [])].map((p) => [p.id, p.name]));
      const readable = (p) => (odd(p) && names.get(p.id) ? { ...p, name: names.get(p.id) } : p);
      actors = actors.map(readable);
      makers = makers.map(readable);
      if (!text.synopsis) text = { synopsis: "", ...pickSynopsis(en) };
    } catch { /* con lo que hay */ }
  }
  const cast = actors.map((p) => p.name);
  const director = makers.map((p) => p.name).join(", ");
  const vids = (j.videos?.results || []).filter((v) => v.site === "YouTube" && (v.type === "Trailer" || v.type === "Teaser"));
  // en Latinoamérica, antes el tráiler doblado allí
  const inSpanish = vids.filter((v) => v.iso_639_1 === "es" && v.type === "Trailer");
  const pick = (titlesAre() === "MX" && inSpanish.find((v) => v.iso_3166_1 && v.iso_3166_1 !== "ES")) || inSpanish[0]
    || vids.find((v) => v.type === "Trailer") || vids[0];
  const reviews = spanishReviews(j.reviews?.results);
  const data = { providers, cast, director, trailer: pick ? `https://www.youtube.com/watch?v=${pick.key}` : "", reviews, ...text, v: EXTRAS_V, c: scope, ...(also ? { also } : {}) };
  // próximo y último capítulo, para enseñarlos en la ficha sin tener que buscarlos
  if (kind === "tv") {
    const ep = (e) => (e?.air_date ? { s: e.season_number, e: e.episode_number, air: e.air_date } : null);
    data.air = { next: ep(j.next_episode_to_air), last: ep(j.last_episode_to_air), ended: ["Ended", "Canceled"].includes(j.status) };
  }
  if (countryScope() !== scope) return data; // cambiaste de país mientras llegaba
  cache[k] = { ts: Date.now(), data };
  saveCache(EXTRAS_CACHE, cache, 7 * 864e5);
  return data;
}

/* Opiniones de usuarios de TMDB, solo en español. Se piden con language=es-ES y,
   por si acaso se cuela alguna en otro idioma, se filtran aquí contando palabras
   muy españolas frente a muy inglesas. Texto limpio de markdown y recortado (va a
   la caché). Hay pocas en español: la ficha siempre ofrece FilmAffinity aparte. */
const ES_WORDS = /\b(que|de|la|el|los|las|una|por|para|con|pero|muy|más|es|está|esta|película|serie|como|del|al|se|lo|su)\b/gi;
const EN_WORDS = /\b(the|and|of|to|is|it|this|that|with|was|but|for|movie|film|are|not|you|have)\b/gi;

export function looksSpanish(text = "") {
  const es = (text.match(ES_WORDS) || []).length;
  const en = (text.match(EN_WORDS) || []).length;
  return es >= 4 && es > en * 2;
}

const cleanReview = (t = "") => t
  .replace(/\r/g, "")
  .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")   // [texto](enlace) → texto
  .replace(/(\*\*|__|\*|~~)/g, "")             // negritas/cursivas/tachados
  .replace(/^#+\s*/gm, "")                       // títulos
  .replace(/\n{3,}/g, "\n\n")
  .trim();

function spanishReviews(results = []) {
  return results
    .filter((r) => looksSpanish(r.content))
    .slice(0, 3)
    .map((r) => {
      const text = cleanReview(r.content);
      return {
        author: r.author_details?.name || r.author || r.author_details?.username || "Anónimo",
        rating: typeof r.author_details?.rating === "number" ? r.author_details.rating : null, // 0–10
        date: r.created_at || "",
        text: text.length > 1500 ? `${text.slice(0, 1500).trimEnd()}…` : text,
      };
    });
}

/* ---------- fechas de emisión por episodio (toque largo en la rejilla) ---------- */

const SEASON_DATES_CACHE = "butaca:seasondates:v1";

/** Fechas de emisión de los episodios de una temporada. Caché de 24 h (los
    episodios futuros pueden cambiar de fecha). */
export async function fetchSeasonDates(item, season, apiKey) {
  if (!apiKey || !item.tmdbId) return [];
  let cache;
  try { cache = JSON.parse(localStorage.getItem(SEASON_DATES_CACHE)) || {}; } catch { cache = {}; }
  const k = `${item.tmdbId}:${season}`;
  const hit = cache[k];
  if (hit && Date.now() - hit.ts < 864e5) return hit.eps;
  const q = new URLSearchParams({ api_key: apiKey, language: "es-ES" });
  const j = await getJSON(`https://api.themoviedb.org/3/tv/${item.tmdbId}/season/${season}?${q}`);
  const eps = (j.episodes || []).map((e) => ({ ep: e.episode_number, air: e.air_date || "" }));
  cache[k] = { ts: Date.now(), eps };
  saveCache(SEASON_DATES_CACHE, cache, 864e5);
  return eps;
}

/* ---------- aviso de nueva temporada (series en pausa / en curso) ---------- */

const TVCHECK = "butaca:tvcheck:v1";

/** Comprueba en TMDB (máx. una vez al día por serie) si hay episodios nuevos.
    Llama a onFound(posterKey, [eps por temporada]) por cada serie con novedades. */
export async function checkSeasonUpdates(items, apiKey, onFound) {
  if (!apiKey) return;
  let cache;
  try { cache = JSON.parse(localStorage.getItem(TVCHECK)) || {}; } catch { cache = {}; }
  const now = Date.now();
  for (const it of items) {
    if (it.type !== "series" || !it.tmdbId) continue;
    if (!["paused", "watching", "watchlist"].includes(it.status)) continue;
    const k = posterKey(it);
    let entry = cache[k];
    if (!entry || now - entry.ts > 864e5) {
      try {
        const q = new URLSearchParams({ api_key: apiKey, language: "es-ES" });
        const j = await getJSON(`https://api.themoviedb.org/3/tv/${it.tmdbId}?${q}`);
        entry = {
          ts: now,
          seasons: (j.seasons || [])
            .filter((s) => s.season_number > 0 && s.episode_count > 0)
            .map((s) => s.episode_count),
        };
        cache[k] = entry;
        saveCache(TVCHECK, cache, 864e5);
      } catch { continue; /* sin red: se reintenta otro día */ }
    }
    const localTotal = it.seasons.reduce((n, s) => n + s.eps, 0);
    const remoteTotal = entry.seasons.reduce((n, e) => n + e, 0);
    if (remoteTotal > localTotal) onFound(k, entry.seasons);
  }
}

/* ---------- Novedades: estrenos de series y pelis (y lo que sale de tus series) ----------
   Idea del usuario: «ya no sé qué series hay o qué sale». Todo de TMDB, en tu país:
   - Series: lo que se estrena entre hace 7 días y dentro de 45, sin realities,
     programas, noticias ni culebrones. Se pregunta por separado por las series NUEVAS
     (por su fecha de estreno) y por las que emiten y se pueden ver en tu país, de donde
     salen las temporadas nuevas. (Hasta la 1.13 se miraban solo las 24 más populares
     con algún capítulo esos días: las semanales y diarias copaban la lista y se
     perdían casi todos los estrenos; el usuario echó en falta «Harry Potter».)
   - Pelis: estrenos en cines de tu país, llegadas a sus plataformas de suscripción y
     próximos estrenos en cines, con la fecha de allí. De los países pequeños TMDB sabe
     poco: entonces se completa con lo internacional, dicho aparte (`world`).
   - Tus series: el último capítulo emitido y el siguiente de cada serie que sigues.
   Caché de 6 h para lo general y por serie para lo tuyo (las terminadas, 30 días). */

const NEWS_CACHE = "butaca:news:v2"; // v2: 1.14, estrenos buscados de otra forma
const AIRING_CACHE = "butaca:airing:v1";
const NOISE_TV = "10763,10764,10766,10767"; // noticias, realities, culebrones, programas

const pad2 = (n) => String(n).padStart(2, "0");
/** "2026-12-17" desplazado n días desde hoy (fecha local). */
export function dayFromToday(n = 0) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/* TMDB admite unas 40 peticiones por segundo y Novedades hace más de 100 al abrirse:
   van en fila, 8 a la vez, y si aun así responde «demasiadas» (429) se espera y se
   repite. Sin esto, las que rebotaban eran series que faltaban en la lista. */
let inFlight = 0;
const queue = [];
async function inLine(fn) {
  if (inFlight >= 8) await new Promise((go) => queue.push(go));
  inFlight++;
  try { return await fn(); } finally { inFlight--; queue.shift()?.(); }
}

const tmdbGet = (path, apiKey, params = {}) => inLine(async () => {
  const url = `https://api.themoviedb.org/3/${path}?${new URLSearchParams({ api_key: apiKey, language: "es-ES", ...params })}`;
  for (let tries = 0; ; tries++) {
    const r = await fetch(url);
    if (r.ok) return r.json();
    if (r.status !== 429 || tries >= 3) throw new Error(`HTTP ${r.status}`);
    await new Promise((ok) => setTimeout(ok, (Number(r.headers.get("retry-after")) || tries + 1) * 1000));
  }
});

/** Título legible: si TMDB no lo tiene en español y viene en hindi, coreano…, el inglés
    (que suele ser el internacional). Si tampoco hay, el original. */
const OTHER_SCRIPT = /(?!\p{Script=Latin})\p{L}/u;
/** El título que se pueda leer: el inglés; si no, otra traducción o un título alternativo
    (muchas series coreanas recientes no tienen ficha en inglés, pero sí nombre). */
async function latinTitle(kind, id, apiKey) {
  return pickTitle(await foreignSheet(kind, id, apiKey));
}
/** La ficha en inglés con sus traducciones: de ahí salen los textos que en español faltan. */
const foreignSheet = (kind, id, apiKey, more = "") =>
  tmdbGet(`${kind}/${id}`, apiKey, { language: "en-US", append_to_response: `translations,alternative_titles${more}` });
/** Sinopsis cuando en español de España no hay: la de otro español; si no, la inglesa. */
function pickSynopsis(j) {
  const es = (j.translations?.translations || []).find((x) => x.iso_639_1 === "es" && x.data?.overview);
  const latin = titlesAre() === "MX" && latinSynopsisOf(j);
  return latin ? { synopsis: latin } : es ? { synopsis: es.data.overview } : j.overview ? { synopsis: j.overview, synopsisEn: true } : {};
}
function pickTitle(j) {
  const ok = (t) => (t && !OTHER_SCRIPT.test(t) ? t : "");
  const main = (titlesAre() === "MX" && ok(latinTitleOf(j))) || ok(j.name || j.title);
  if (main) return main;
  const tr = (j.translations?.translations || []).map((x) => ({ k: x.iso_639_1, t: ok(x.data?.name || x.data?.title) })).filter((x) => x.t);
  const alt = (j.alternative_titles?.results || j.alternative_titles?.titles || [])
    .map((x) => ({ k: x.iso_3166_1, t: ok(x.title), roman: /roman/i.test(x.type || "") })).filter((x) => x.t);
  const by = (list, keys) => keys.map((k) => list.find((x) => x.k === k && !x.roman)).find(Boolean);
  // la transcripción («Chwisabyeong…») solo si no hay nada mejor
  return (by(tr, ["es", "en"]) || by(alt, titlesAre() === "MX" ? [getCountry(), "MX", "AR", "US", "GB", "ES"] : ["ES", "US", "GB", "MX", "AR"]) || tr[0] || alt.find((x) => !x.roman) || alt[0])?.t || "";
}
async function readableTitle(kind, id, title, apiKey) {
  if (!title || !OTHER_SCRIPT.test(title)) return title;
  try { return (await latinTitle(kind, id, apiKey)) || title; } catch { return title; }
}

/** Títulos de tu videoteca en otro alfabeto → el inglés, si lo hay. Se guardaban así antes
    de la 1.14. Si TMDB no tiene otro, se vuelve a mirar a la semana. */
const TITLES_CACHE = "butaca:titles:v2"; // v2: 1.16, mira también traducciones y alternativos
const TITLE_ORDER = ["watching", "paused", "watchlist", "watched", "dropped", "skipped"];
export async function readableTitles(lib, apiKey, onTitle) {
  let cache;
  try { cache = JSON.parse(localStorage.getItem(TITLES_CACHE)) || {}; } catch { cache = {}; }
  const odd = lib.filter((i) => i.tmdbId && OTHER_SCRIPT.test(i.title)
    && !(Date.now() - cache[`${i.type}:${i.tmdbId}`]?.ts < 7 * 864e5))
    // primero los que ves cada día: en una videoteca real había 600 por arreglar, casi
    // todos descartados, y a la serie que estaba viendo le tocaba el puesto 122
    .sort((a, b) => TITLE_ORDER.indexOf(a.status) - TITLE_ORDER.indexOf(b.status))
    .slice(0, 40);
  if (!odd.length) return;
  await inBatches(odd, 4, async (i) => {
    const kind = i.type === "series" ? "tv" : "movie";
    try {
      const readable = await latinTitle(kind, i.tmdbId, apiKey);
      if (readable) onTitle(i, readable);
      else cache[`${i.type}:${i.tmdbId}`] = { ts: Date.now() };
    } catch { /* sin red: la próxima vez */ }
  });
  saveCache(TITLES_CACHE, cache, 7 * 864e5);
  try { localStorage.removeItem("butaca:titles:v1"); } catch { /* nada */ }
}

/** Los títulos de TU videoteca, como se llaman en tu país. Lo guardado con la 1.17 (o antes de
    cambiar de país) trae los de España: se cambian título, sinopsis y carátula, y se apunta en
    `tl`. Primero lo que ves cada día; lo que no te interesa, no (en una videoteca real son
    cientos): si vuelve a interesarte, entonces. `onBatch(Map id → cambios)` de 20 en 20, para no guardar
    y repintar la videoteca con cada uno; `alive()` corta si se cambia otra vez de país. */
export const needsLocalTitle = (i) => !!i.tmdbId && i.status !== "skipped" && (i.tl || "ES") !== titlesAre();
export async function localTitles(lib, apiKey, onBatch, alive = () => true) {
  const want = titlesAre();
  const todo = lib.filter(needsLocalTitle).sort((a, b) => TITLE_ORDER.indexOf(a.status) - TITLE_ORDER.indexOf(b.status));
  let renamed = 0;
  for (let n = 0; n < todo.length && alive(); n += 20) {
    const changes = new Map();
    let down = 0;
    await inBatches(todo.slice(n, n + 20), 4, async (i) => {
      const kind = i.type === "series" ? "tv" : "movie";
      try {
        const j = await tmdbGet(`${kind}/${i.tmdbId}`, apiKey, { language: `es-${want}`, append_to_response: "translations,alternative_titles" });
        const spain = (j.translations?.translations || []).find((x) => x.iso_639_1 === "es" && x.iso_3166_1 === "ES")?.data;
        const title = await readableTitle(kind, i.tmdbId, want === "MX" ? latinTitleOf(j, spain?.title || spain?.name || i.title) : j.title || j.name || i.title, apiKey);
        const synopsis = want === "MX" ? latinSynopsisOf(j) : j.overview;
        if (title !== i.title) renamed++;
        changes.set(i.id, {
          title, tl: want,
          ...(synopsis && i.synopsis ? { synopsis, synopsisEn: undefined } : {}),
          ...(j.poster_path && (!i.img || i.img.includes("image.tmdb.org")) ? { img: `https://image.tmdb.org/t/p/w342${j.poster_path}` } : {}),
        });
      } catch (e) {
        if (/HTTP 404/.test(e.message)) changes.set(i.id, { tl: want }); // ya no está en TMDB: se queda como estaba
        else down++;
      }
    });
    if (!alive()) return 0;
    if (changes.size) onBatch(changes);
    if (down) break; // sin red: lo que falte, la próxima vez
  }
  return renamed;
}

/** Cartas (Descubrir, buscador) que se puedan leer: títulos en otro alfabeto y, si `texts`,
    las que vienen sin sinopsis. Con tope de tiempo: mejor una carta en coreano que esperar. */
export async function readableCards(cards, apiKey, { texts = true, wait = 2500 } = {}) {
  const need = cards.filter((c) => c.tmdbId && (OTHER_SCRIPT.test(c.title || "") || (texts && !c.synopsis)));
  if (!need.length || !apiKey) return cards;
  const fixed = new Map();
  const work = Promise.all(need.map(async (c) => {
    try {
      const j = await foreignSheet(c.type === "series" ? "tv" : "movie", c.tmdbId, apiKey);
      const title = OTHER_SCRIPT.test(c.title || "") ? pickTitle(j) || c.title : c.title;
      fixed.set(c, { ...c, title, ...(c.synopsis ? {} : pickSynopsis(j)) });
    } catch { /* se queda como venía */ }
  }));
  await Promise.race([work, new Promise((r) => setTimeout(r, wait))]);
  return cards.map((c) => fixed.get(c) || c);
}

/** Como Promise.all, pero de n en n (para no ametrallar a TMDB). */
async function inBatches(list, n, fn) {
  const out = new Array(list.length);
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < list.length; i = next++) out[i] = await fn(list[i], i);
  };
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, worker));
  return out;
}

/* Con los datos de verdad (31 dic 2026) «Harry Potter», de HBO Max, salía como de Movistar
   en España («Ficción Total», un paquete que revende otras) y en Argentina («MovistarTV»):
   JustWatch los pone antes. Van detrás de las plataformas de verdad, y las variantes de una
   misma («Netflix Standard with Ads», «Crunchyroll Amazon Channel»), al final. */
const VARIANT = /(amazon|apple tv).* channel|with ads|con anuncios|\bpremium$/i;
const RESELLER = /ficción total|movistar ?tv|fubo|tivify|claro ?tv|\bdgo\b|directv|\bflow\b|telecentro|izzi|tigo/i;
const byWeight = (list) => {
  const rank = (p) => (VARIANT.test(p.provider_name) ? 1e4 : RESELLER.test(p.provider_name) ? 5e3 : 0) + (p.display_priority ?? 999);
  return [...list].sort((a, b) => rank(a) - rank(b)).map((p) => shortPlatform(p.provider_name));
};
/** Todas las de una lista, sin repetir la misma con otro nombre: de «Netflix, Netflix Standard
    with Ads, HBO Max, HBO Max Amazon Channel», «Netflix, HBO Max». */
const platforms = (list = []) => byWeight(list).filter((n, i, all) => all.indexOf(n) === i && !all.some((o) => o !== n && n.startsWith(`${o} en `)));

/** La plataforma PRINCIPAL en ese país ("" si no hay): la de más peso según JustWatch. `kinds`: suscripción y, si se pide, gratis o con anuncios. */
function providerIn(country, j, kinds = ["flatrate"]) {
  const here = j?.["watch/providers"]?.results?.[dataCountry(country)] || {};
  const list = kinds.map((k) => here[k]).find((l) => l?.length) || [];
  return byWeight(list)[0] || "";
}

/** «MGM Plus Amazon Channel» → «MGM+ en Prime»: que quepa en la fila junto a la fecha. */
function shortPlatform(name) {
  return name
    .replace(/ (standard )?(with ads|con anuncios)$/i, "")
    .replace(/ Amazon Channel$/i, " en Prime").replace(/ Apple TV Channel$/i, " en Apple TV")
    .replace(/^Amazon Prime Video/i, "Prime Video")
    .replace(/^Movistar Plus\+.*$/i, "Movistar Plus+")
    .replace(/^(MGM|Disney|Paramount) Plus\b/i, "$1+").replace(/^Paramount\+ (Premium|Essential)$/i, "Paramount+");
}
/** Dónde verla: en tu país y, si allí no está, en el que has sumado (`place` lo dice). */
function whereToSee(j, kinds, countries = [getCountry(), getAlso()]) {
  for (const c of countries) {
    const provider = c && providerIn(c, j, kinds);
    if (provider) return { provider, ...(c !== getCountry() ? { place: c } : {}) };
  }
  return { provider: "" };
}
const SERIES_KINDS = ["flatrate", "free", "ads"]; // en series cuentan RTVE Play y similares
const shortSynopsis = (item) => (item.synopsis?.length > 600 ? { ...item, synopsis: `${item.synopsis.slice(0, 600).trimEnd()}…` } : item);

function uniqueById(results) {
  const seen = new Set();
  return results.filter((r) => r.poster_path && !seen.has(r.id) && seen.add(r.id));
}

/* `trouble.n` cuenta lo que no respondió: si TMDB falla a medias se enseña lo que haya,
   pero no se guarda (ver fetchNews). */
async function newsSeries(ask) {
  const { apiKey, trouble, detail } = ask;
  const from = dayFromToday(-7);
  const to = dayFromToday(45);
  const inWindow = (d) => !!d && d >= from && d <= to;
  const search = (pages, params) => Promise.all(pages.map((page) =>
    listed("discover/tv", apiKey, {
      sort_by: "popularity.desc", without_genres: NOISE_TV, include_adult: "false", page: String(page), ...params,
    }, tmdbGet).catch(() => { trouble.n++; return []; }))).then((all) => all.flat());
  const airing = (country) => search([1, 2, 3], {
    "air_date.gte": from, "air_date.lte": to, watch_region: dataCountry(country), with_watch_monetization_types: "flatrate|free|ads",
  });
  const [brandNew, onAir, onAirThere] = await Promise.all([
    // series nuevas: aún sin plataforma conocida muchas veces, así que no se les exige
    search([1, 2], { "first_air_date.gte": from, "first_air_date.lte": to }),
    // las que emiten y se pueden ver aquí: entre ellas, las que estrenan temporada
    airing(getCountry()),
    getAlso() ? airing(getAlso()) : [],
  ]);
  const candidates = uniqueById([...brandNew, ...onAir, ...onAirThere]);
  const found = await inBatches(candidates, 8, async (r) => {
    const j = await detail(`tv/${r.id}`, "watch/providers", r.sure);
    const premieres = (j?.seasons || [])
      .filter((s) => s.season_number > 0 && inWindow(s.air_date))
      .map((s) => ({ season: s.season_number, date: s.air_date }));
    // recién anunciadas: la serie ya tiene fecha pero su primera temporada, todavía no
    if (!premieres.some((p) => p.season === 1) && inWindow(r.first_air_date)) premieres.push({ season: 1, date: r.first_air_date });
    if (!premieres.length) return [];
    const base = shortSynopsis(mapTmdbResult({ ...r, media_type: "tv" }));
    const item = { ...base, title: await titleHere("tv", r.id, base.title, r.sure ? null : j, apiKey) };
    return premieres.map((p) => ({ item, ...p, kind: p.season === 1 ? "series" : "season", ...whereToSee(j, SERIES_KINDS) }));
  });
  return found.flat().sort((a, b) => a.date.localeCompare(b.date));
}

/** Fecha de estreno EN ESE PAÍS de unos tipos (3 cines, 2 limitado, 4 digital) dentro de
    [from, to]. Una peli puede tener varias: un reestreno conserva la de 1994, y un pase
    limitado en octubre no es su estreno de enero — vale la que cae en la ventana. */
function localDate(country, j, types, from, to) {
  const here = j?.release_dates?.results?.find((r) => r.iso_3166_1 === dataCountry(country))?.release_dates || [];
  return here.filter((d) => types.includes(d.type))
    .map((d) => (d.release_date || "").slice(0, 10))
    .filter((d) => d >= from && d <= to)
    .sort()[0] || "";
}

/** El título en tu país, sacado de su ficha, y que se pueda leer. */
const titleHere = (kind, id, title, sheet, apiKey) =>
  readableTitle(kind, id, sheet && titlesAre() === "MX" ? latinTitleOf(sheet, title) : title, apiKey);

/** `region: false` = de cualquier país: la fecha es entonces la del estreno original, y con
    `general: false` no se enseña (no dice cuándo llegó a una plataforma de aquí). */
async function movieList({ apiKey, trouble, detail }, country, params, types, { take = 12, region = true, general = true } = {}) {
  const from = params["release_date.gte"] || params["primary_release_date.gte"];
  const to = params["release_date.lte"] || params["primary_release_date.lte"];
  const results = await listed("discover/movie", apiKey, { sort_by: "popularity.desc", include_adult: "false", ...(region ? { region: dataCountry(country) } : {}), ...params }, tmdbGet)
    .catch(() => { trouble.n++; return []; });
  const candidates = uniqueById(results).slice(0, take);
  const details = await inBatches(candidates, 4, (r) => detail(`movie/${r.id}`, "release_dates,watch/providers", r.sure));
  const titles = await inBatches(candidates, 4, (r, i) => titleHere("movie", r.id, r.title, r.sure ? null : details[i], apiKey));
  return candidates.map((r, i) => ({
    item: { ...shortSynopsis(mapTmdbResult({ ...r, media_type: "movie" })), title: titles[i] },
    // sin fecha conocida en tu país: la general si cuadra; si no, mejor ninguna que una falsa
    date: localDate(country, details[i], types, from, to) || (general && r.release_date >= from && r.release_date <= to ? r.release_date : ""),
    provider: providerIn(country, details[i]),
  }));
}

/** Las tres listas de un país. */
async function moviesOf(country, ask) {
  const list = (...a) => movieList(ask, country, ...a);
  const digital = { with_release_type: "4", "release_date.gte": dayFromToday(-30), "release_date.lte": dayFromToday(1),
    watch_region: dataCountry(country), with_watch_monetization_types: "flatrate" };
  const [recent, streaming, soon] = await Promise.all([
    list({ with_release_type: "2|3", "release_date.gte": dayFromToday(-14), "release_date.lte": dayFromToday(3) }, [3, 2]),
    list(digital, [4]),
    list({ with_release_type: "2|3", "release_date.gte": dayFromToday(4), "release_date.lte": dayFromToday(60) }, [3, 2]),
  ]);
  // con pocos estrenos, lo gordo de hace tres semanas sigue en cartelera: se añade detrás. Donde
  // hay de sobra no, y nada de reestrenos («Duna», «Oldboy»), que echaban a los de casa
  let cinema = recent;
  if (country !== "ES" && recent.length < ENOUGH) {
    const have = new Set([...recent, ...soon].map((m) => m.item.tmdbId));
    const before = await list({ with_release_type: "2|3", "release_date.gte": dayFromToday(-BACK), "release_date.lte": dayFromToday(-15), "primary_release_date.gte": dayFromToday(-400) }, [3, 2]);
    cinema = [...recent, ...before.filter((m) => !have.has(m.item.tmdbId))].slice(0, 12);
  }
  let onTv = streaming.filter((m) => m.provider);
  // fuera de España muchas llegadas a plataformas no tienen fecha local apuntada: valen las
  // digitales de cualquier país que YA se puedan ver en el tuyo (sin fecha, que no se sabe).
  // Solo recientes: una de 2008 que ese mes se reedita en algún sitio no es una novedad
  if (country !== "ES" && onTv.length < ENOUGH) {
    const have = new Set([...cinema, ...onTv, ...soon].map((m) => m.item.tmdbId));
    onTv = [...onTv, ...(await list({ ...digital, "primary_release_date.gte": dayFromToday(-400) }, [4], { region: false, general: false })).filter((m) => m.provider && !have.has(m.item.tmdbId))];
  }
  // en salas contadas ahora y en todas más adelante: una sola vez, en cartelera
  const now = new Set(cinema.map((m) => m.item.tmdbId));
  return { cinema, streaming: onTv, soon: soon.filter((m) => !now.has(m.item.tmdbId)), fresh: recent.length + soon.length };
}

/* Medido con datos de verdad (31 dic 2026), en cines desde hace 14 días + próximamente: España, Argentina y
   México, 24; Chile y Colombia, 17-19; Uruguay, 9; Bolivia, 8; Ecuador, 5; Guatemala, 4; Costa
   Rica y El Salvador, 3; R. Dominicana, 1; Cuba, 0. */
const ENOUGH = 10; // con menos que estos, se ofrece sumar otro país
const FEW = 6;     // y con menos que estos, se completa con lo internacional
const BACK = 28;   // días que se considera «en cines» donde hay pocos (lo normal son 14)
async function newsMovies(ask) {
  const country = getCountry();
  const also = getAlso();
  const [mine, theirs] = await Promise.all([moviesOf(country, ask), also ? moviesOf(also, ask) : null]);
  const few = country !== "ES" && mine.fresh < ENOUGH;
  // lo de tu país manda: del otro, solo lo que en el tuyo no sale en ninguna lista
  const seen = new Set([...mine.cinema, ...mine.streaming, ...mine.soon].map((m) => m.item.tmdbId));
  const others = (l) => l.filter((m) => !seen.has(m.item.tmdbId) && seen.add(m.item.tmdbId));
  const both = (k) => [...mine[k], ...(theirs ? others(theirs[k]).map((m) => ({ ...m, place: also })) : [])];
  const cinema = both("cinema");
  const streaming = both("streaming");
  const soon = both("soon");
  let world = [];
  if (country !== "ES" && cinema.length + soon.length < FEW) {
    world = others(await movieList(ask, country, { with_release_type: "2|3", "primary_release_date.gte": dayFromToday(-BACK), "primary_release_date.lte": dayFromToday(45),
      with_original_language: "en|es" }, [3, 2], { region: false })); // sin esto se colaban turcas e indias que allí no llegan
  }
  const newest = (a, b) => b.date.localeCompare(a.date);
  const first = (a, b) => (a.date || "9").localeCompare(b.date || "9"); // sin fecha, al final
  return { cinema: cinema.sort(newest), streaming: streaming.sort(newest), soon: soon.sort(first), world: world.sort(first), few };
}

/** Estrenos generales (series y pelis). Caché de 6 h; `force` la salta. */
export async function fetchNews(apiKey, { force = false } = {}) {
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(NEWS_CACHE)); } catch { /* nada */ }
  const country = countryScope();
  if ((cached?.country || "ES") !== country) cached = null; // de otro país, ni sin red
  if (!force && cached && Date.now() - cached.ts < 6 * 36e5 && cached.day === dayFromToday(0)) return cached.data;
  const trouble = { n: 0 };
  const sheets = new Map(); // con dos países, la misma ficha se pide una sola vez
  const detail = (path, parts, sure) => {
    if (!sheets.has(path)) {
      sheets.set(path, tmdbGet(path, apiKey, { append_to_response: parts + titleParts(sure) }).catch(() => { trouble.n++; return null; }));
    }
    return sheets.get(path);
  };
  const ask = { apiKey, trouble, detail };
  const [series, movies] = await Promise.all([newsSeries(ask), newsMovies(ask)]);
  const data = { series, movies };
  const empty = !series.length && !movies.cinema.length && !movies.streaming.length && !movies.soon.length && !movies.world.length;
  if (empty && trouble.n) { if (cached) return cached.data; throw new Error("sin red"); } // lo último que hubo
  if (countryScope() !== country) return data; // has cambiado de país mientras cargaba: esto ya no es de nadie
  if (trouble.n) return data; // a medias: se enseña, pero no se guarda 6 h — se reintenta al volver a entrar
  try { localStorage.setItem(NEWS_CACHE, JSON.stringify({ ts: Date.now(), day: dayFromToday(0), country, data })); }
  catch { try { localStorage.removeItem(NEWS_CACHE); } catch { /* nada */ } }
  return data;
}

export const NOT_MINE = ["dropped", "skipped"];

/** Lo que sale de TUS series: el último capítulo emitido y el siguiente, entre hace 7
    días y dentro de 30. De las que ya viste enteras solo interesa si vuelven (E1 de
    una temporada nueva); de las que sigues, cada capítulo. Las que no te interesan o
    abandonaste no son «tuyas», pero si se estrenan ahora vienen también, para que
    Novedades las enseñe con los demás estrenos: ahí sale todo. */
export async function fetchMyEpisodes(lib, apiKey) {
  let cache;
  try { cache = JSON.parse(localStorage.getItem(AIRING_CACHE)) || {}; } catch { cache = {}; }
  const now = Date.now();
  const scope = countryScope();
  const mine = lib.filter((i) => i.type === "series" && i.tmdbId
    && (!NOT_MINE.includes(i.status) || (i.released || "") >= dayFromToday(-7)));
  const pick = (e) => (e && e.air_date ? { s: e.season_number, e: e.episode_number, air: e.air_date, name: e.name || "" } : null);
  await inBatches(mine, 4, async (it) => {
    const k = `${it.tmdbId}`;
    const entry = cache[k];
    // (las guardadas por versiones que no apuntaban el título se vuelven a pedir)
    if (entry && entry.title !== undefined && (entry.c || "ES") === scope && now - entry.ts < (entry.ended ? 30 * 864e5 : 20 * 36e5)) return;
    try {
      const j = await tmdbGet(`tv/${it.tmdbId}`, apiKey, { append_to_response: `watch/providers${titleParts(it.tl === "MX")}` });
      if (countryScope() !== scope) return; // cambiaste de país mientras llegaba
      const { provider: on, place } = whereToSee(j, SERIES_KINDS);
      cache[k] = {
        ts: now,
        ended: ["Ended", "Canceled"].includes(j.status),
        last: pick(j.last_episode_to_air),
        next: pick(j.next_episode_to_air),
        on, ...(place ? { place } : {}), c: scope, // dónde verla, y para qué país se miró
        title: await titleHere("tv", it.tmdbId, it.title, it.tl === "MX" ? null : j, apiKey),
      };
    } catch { /* sin red: se reintenta la próxima vez */ }
  });
  saveCache(AIRING_CACHE, cache, 30 * 864e5);
  const from = dayFromToday(-7);
  const to = dayFromToday(30);
  const events = [];
  for (const it of mine) {
    const entry = cache[`${it.tmdbId}`];
    if (!entry) continue;
    for (const ep of [entry.last, entry.next]) {
      if (!ep || ep.air < from || ep.air > to) continue;
      const premiere = ep.e === 1;
      // ya vista: solo si vuelve (o si le has encendido la campana); descartada: igual
      if ((it.status === "watched" || NOT_MINE.includes(it.status)) && !premiere && it.alerts !== true) continue;
      events.push({
        item: it, date: ep.air, season: ep.s, episode: ep.e, name: ep.name,
        kind: premiere ? (ep.s === 1 ? "series" : "season") : "episode",
        ...((entry.c || "ES") === scope ? { provider: entry.on || "", place: entry.place } : { provider: "" }), title: entry.title,
      });
    }
  }
  return events.sort((a, b) => a.date.localeCompare(b.date));
}
