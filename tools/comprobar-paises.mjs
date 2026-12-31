// TEMPORAL: pasa el código de la app (src/enrich.js) por TMDB de verdad, país a país, para
// ver qué estrenos, plataformas y títulos salen antes de publicar la 1.18. No imprime la clave.
import { gzipSync } from "node:zlib";
const KEY = process.env.BUTACA_TMDB_KEY;
if (!KEY) { console.log("sin clave"); process.exit(1); }
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
Object.defineProperty(globalThis, "navigator", { value: { language: "es-419" }, configurable: true });

// cada consulta, una sola vez aunque la pidan varios países; y lo grabado, para repetirlo en local
const real = globalThis.fetch;
const memo = new Map();
let grabar = null, consultas = 0, fallos = [];
globalThis.fetch = async (url) => {
  const u = new URL(url); u.searchParams.delete("api_key");
  const k = u.pathname.replace("/3/", "") + "?" + u.searchParams;
  if (!memo.has(k)) memo.set(k, (async () => {
    consultas++;
    for (let n = 0; ; n++) {
      const r = await real(url);
      if (r.status === 429 && n < 6) { await new Promise((ok) => setTimeout(ok, 1500 * (n + 1))); continue; }
      if (!r.ok) fallos.push(`${r.status} ${k.slice(0, 80)}`);
      return { status: r.status, text: await r.text() };
    }
  })());
  const { status, text } = await memo.get(k);
  if (grabar) grabar[k] = { status, text };
  return new Response(text, { status, headers: { "content-type": "application/json" } });
};
const A = await import("../src/enrich.js");
const C = await import("../src/country.js");
const corto = (e) => `${e.date || "sin fecha"} ${e.item.title}${e.provider ? ` [${e.provider}]` : ""}${e.place ? ` {${e.place}}` : ""}`;
const pon = (code, also = "") => { store.clear(); C.setCountry(code); C.setAlso(also); };

console.log("##PAISES");
const TODOS = "ES AR BO CL CO CR CU DO EC SV GT GQ HN MX NI PA PY PE PR US UY VE BR".split(" ");
for (const code of TODOS) {
  pon(code);
  try {
    const n = await A.fetchNews(KEY);
    const m = n.movies;
    console.log(`\n# ${code} cines=${m.cinema.length} plataformas=${m.streaming.length} proximas=${m.soon.length} mundo=${m.world.length} pocos=${!!m.few} series=${n.series.length} seriesConPlataforma=${n.series.filter((s) => s.provider).length}`);
    for (const k of ["cinema", "streaming", "soon", "world"]) console.log(`  ${k}: ${m[k].map(corto).join(" | ")}`);
    if (["ES", "AR", "MX", "UY", "BO"].includes(code)) console.log(`  series: ${n.series.map((e) => `${corto(e)} T${e.season}`).join(" | ")}`);
  } catch (e) { console.log(`# ${code} ERROR ${e.message.replaceAll(KEY, "***")}`); }
}
console.log("\n##SUMADOS");
for (const [a, b] of [["UY", "AR"], ["BO", "AR"], ["DO", "MX"], ["SV", "MX"]]) {
  pon(a, b);
  const m = (await A.fetchNews(KEY)).movies;
  console.log(`# ${a}+${b} cines=${m.cinema.length} plataformas=${m.streaming.length} proximas=${m.soon.length} mundo=${m.world.length}\n  cinema: ${m.cinema.map(corto).join(" | ")}\n  streaming: ${m.streaming.map(corto).join(" | ")}`);
}

console.log("\n##TITULOS (original · España · lista en LatAm · ficha en MX / AR)");
for (const type of ["movie", "series"]) for (const page of [1, 2, 3]) {
  pon("ES");
  const es = new Map((await A.fetchStarterPicks(type, KEY, page)).map((i) => [i.tmdbId, i]));
  pon("MX");
  const mx = await A.fetchStarterPicks(type, KEY, page);
  const ficha = {};
  for (const c of ["MX", "AR"]) {
    pon(c);
    const lib = [...es.values()].map((i, n) => ({ ...i, id: n, status: "watched" }));
    const out = new Map(lib.map((i) => [i.id, i]));
    await A.localTitles(lib, KEY, (ch) => ch.forEach((v, id) => out.set(id, { ...out.get(id), ...v })));
    ficha[c] = new Map([...out.values()].map((i) => [i.tmdbId, i]));
  }
  for (const m of mx) {
    const e = es.get(m.tmdbId); const f = ficha.MX.get(m.tmdbId); const a = ficha.AR.get(m.tmdbId);
    if (!e) { console.log(`${type} ${m.tmdbId} · (solo en la lista de allí) ${m.title}`); continue; }
    const marca = f.title !== m.title ? "  <<< lista≠ficha" : "";
    console.log(`${type} ${m.tmdbId} · ${e.title} · ${m.title} · ${f.title}${a.title !== f.title ? ` / ${a.title}` : ""}${marca}${m.img !== e.img ? " (otra carátula)" : ""}${m.synopsis === e.synopsis ? " (sinopsis de España)" : ""}`);
  }
}
console.log("\n##DESCUBRIR");
pon("AR");
console.log("tendencias: " + (await A.fetchTrending(KEY, 1)).map((i) => i.title).join(" | "));
console.log("clasicos: " + (await A.fetchClassics(KEY, 1)).slice(0, 30).map((i) => i.title).join(" | "));
for (const q of ["mi pobre angelito", "duro de matar", "solo en casa", "la novicia rebelde", "intensamente"]) console.log(`buscar «${q}»: ` + (await A.searchTmdb(q, KEY)).slice(0, 5).map((i) => `${i.title} (${i.year})`).join(" | "));

console.log("\n##FICHAS (plataformas y tráiler)");
for (const code of ["ES", "MX", "AR", "UY", "BO", "VE", "CU"]) {
  pon(code, code === "BO" ? "AR" : "");
  for (const it of [{ type: "movie", tmdbId: 1003596, title: "Doomsday" }, { type: "series", tmdbId: 224372, title: "Un caballero de los 7 reinos" }, { type: "series", tmdbId: 1396, title: "Breaking Bad" }, { type: "movie", tmdbId: 771, title: "Home Alone" }, { type: "movie", tmdbId: 150540, title: "Inside Out" }]) {
    const x = await A.fetchExtras(it, KEY);
    console.log(`${code} ${it.title}: ${x.providers.join(", ") || "—"}${x.also ? ` + ${x.also.code}: ${x.also.providers.join(", ") || "—"}` : ""} · ${x.trailer || "sin tráiler"} · ${(x.synopsis || "").slice(0, 70)}`);
  }
}
// crudo de unas cuantas fichas, para comprobar cómo vienen los datos
console.log("\n##CRUDO");
for (const p of ["movie/1314481", "tv/258862", "movie/2164", "movie/9377"]) {
  const j = await (await fetch(`https://api.themoviedb.org/3/${p}?api_key=${KEY}&language=es-MX&append_to_response=translations,alternative_titles`)).json();
  console.log(p, JSON.stringify({ title: j.title || j.name, overview: (j.overview || "").slice(0, 40), poster: j.poster_path, es: j.translations.translations.filter((t) => t.iso_639_1 === "es").map((t) => [t.iso_3166_1, t.data.title ?? t.data.name, (t.data.overview || "").slice(0, 30)]), alt: (j.alternative_titles.titles || j.alternative_titles.results).filter((t) => ["ES", "MX", "AR", "CL", "CO", "PE", "UY", "VE"].includes(t.iso_3166_1)) }));
}
for (const l of ["es-ES", "es-MX"]) { const j = await (await fetch(`https://api.themoviedb.org/3/search/movie?api_key=${KEY}&language=${l}&query=The%20Devil%20Wears%20Prada%202`)).json(); console.log("lista", l, JSON.stringify(j.results.slice(0, 1).map((r) => [r.id, r.title, r.original_title, (r.overview || "").slice(0, 40)]))); }
console.log("\n##TRAILERS");
for (const [id, n] of [[771, "Home Alone"], [1022789, "Inside Out 2"], [1003596, "Doomsday"], [1241982, "Moana 2"], [150540, "Inside Out"]]) for (const [l, inc] of [["es-ES", "es,en"], ["es-MX", "es,en"], ["es-MX", "es-MX,es,en"]]) {
  const j = await (await fetch(`https://api.themoviedb.org/3/movie/${id}/videos?api_key=${KEY}&language=${l}&include_video_language=${inc}`)).json();
  const v = j.results.filter((x) => ["Trailer", "Teaser"].includes(x.type));
  console.log(n, l, inc, "→", v.filter((x) => x.iso_639_1 === "es").slice(0, 8).map((x) => `${x.iso_3166_1}:${x.type}:${x.name.slice(0, 45)}`).join(" | ") || "ninguno en español", "· en:", v.filter((x) => x.iso_639_1 === "en").length);
}
const reg = await (await fetch(`https://api.themoviedb.org/3/watch/providers/regions?api_key=${KEY}&language=es-ES`)).json();
console.log("paises con plataformas:", reg.results.map((r) => r.iso_3166_1).join(" "));
console.log(`\nconsultas: ${consultas} · fallos: ${fallos.length} ${fallos.slice(0, 8).join(" ; ")}`);

// lo que pide la app en estos países, para abrirla en local con datos de verdad
grabar = {};
for (const [a, b] of [["ES", ""], ["AR", ""], ["UY", ""], ["UY", "AR"], ["DO", ""], ["PE", ""], ["MX", ""]]) { pon(a, b); await A.fetchNews(KEY); }
const lite = Object.fromEntries(Object.entries(grabar).map(([k, { status, text }]) => {
  const j = JSON.parse(text);
  if (j.translations) j.translations.translations = j.translations.translations.filter((t) => ["es", "en"].includes(t.iso_639_1));
  for (const x of ["production_companies", "production_countries", "spoken_languages", "networks", "belongs_to_collection", "created_by"]) delete j[x];
  if (j.release_dates) j.release_dates.results = j.release_dates.results.filter((r) => "ES AR UY DO".includes(r.iso_3166_1));
  const wp = j["watch/providers"]?.results; if (wp) j["watch/providers"].results = Object.fromEntries(Object.entries(wp).filter(([c]) => ["ES", "AR", "UY", "DO", "PE", "MX"].includes(c)));
  return [k, status === 200 ? j : { __status: status }];
}));
const b64 = gzipSync(JSON.stringify(lite), { level: 9 }).toString("base64");
console.log("##GRABADO", b64.length);
for (let i = 0; i < b64.length; i += 4000) console.log("@@" + b64.slice(i, i + 4000));
console.log("##FIN");
// (repetida con los títulos sueltos resueltos)
