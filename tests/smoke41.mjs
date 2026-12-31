// Los títulos de cada sitio (31 dic 2026). El usuario: «en Latinoamérica no les gustan los
// títulos españoles… les echa tanto para atrás como las fechas». TMDB guarda aparte los de
// Latinoamérica (es-MX) y no rellena uno con otro: si falta, devuelve el original y la
// sinopsis vacía. Aquí se imita eso mismo.
import { PAGE } from "./server.mjs";
import { chromium } from "playwright-core";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
let fallos = 0;
const ok = (label, cond) => { if (!cond) fallos++; console.log(`${cond ? "✓" : "✗ FALLO"} ${label}`); };

// [id, original, idioma original, en España, ficha latinoamericana, títulos alternativos]
// ficha: null = no hay · { t, o } = título ("" si es como el original) y sinopsis
const DB = {
  1: ["Home Alone", "en", "Solo en casa", { t: "Mi pobre angelito", o: "Kevin (LatAm)." }],
  2: ["Die Hard", "en", "Jungla de cristal", { t: "Duro de matar", o: "" }],             // título sí, sinopsis no
  3: ["Batman Begins", "en", "Batman Inicia España", { t: "", o: "Bruce (LatAm)." }],    // allí se llama como el original
  4: ["Weird Movie", "en", "Peli rarita", null],                                          // no hay nada: el original
  5: ["Intouchables", "fr", "Intocable", null, [["MX", "Amigos intocables"]]],            // solo título alternativo
  6: ["Un film", "fr", "Una peli francesa", null],                                        // ni eso: el de España, que se entiende
  7: ["기생충", "ko", "Parásitos España", { t: "Parásitos", o: "Los Kim (LatAm)." }],
  8: ["The Fast and the Furious", "en", "A todo gas", { t: "Rápido y furioso", o: "Coches (LatAm)." }, [["AR", "Rapidísimo"]]],
};
const TVDB = { 50: ["Breaking Something", "en", "Rompiendo Algo España", { t: "Rompiendo todo", o: "Walter (LatAm)." }] };
const pedido = [];
function row(id, lang, tv) {
  const [orig, ol, es, mx] = (tv ? TVDB : DB)[id];
  const t = lang === "es-MX" ? mx?.t || orig : es;
  return {
    id: Number(id), media_type: tv ? "tv" : "movie", [tv ? "name" : "title"]: t, [tv ? "original_name" : "original_title"]: orig, original_language: ol,
    overview: lang === "es-MX" ? mx?.o || "" : `Sinopsis de España, la ${id}.`, [tv ? "first_air_date" : "release_date"]: "1990-11-16", vote_average: 7, vote_count: 900,
    poster_path: lang === "es-MX" && mx ? `/mx${id}.jpg` : `/es${id}.jpg`,
  };
}
function sheet(id, lang, append, tv, videos = "") {
  const [, , es, mx, alt = []] = (tv ? TVDB : DB)[id];
  const name = tv ? "name" : "title";
  return {
    ...row(id, lang, tv), genres: [{ name: "Comedia" }], ...(tv ? { status: "Ended", seasons: [{ season_number: 1, episode_count: 7 }] } : { runtime: 103 }),
    credits: { cast: [{ id: 1, name: "Actor" }], crew: [] }, "watch/providers": { results: {} }, reviews: { results: [] },
    videos: { results: [
      { site: "YouTube", type: "Trailer", iso_639_1: "es", iso_3166_1: "ES", key: "dobladoespana" },
      ...(videos.includes("es-MX") ? [{ site: "YouTube", type: "Trailer", iso_639_1: "es", iso_3166_1: "MX", key: "dobladolatino" }] : [])] }, // con «es» a secas no viene
    ...(append.includes("translations") ? { translations: { translations: [
      { iso_639_1: "en", iso_3166_1: "US", data: { [name]: "", overview: "In English." } },
      { iso_639_1: "es", iso_3166_1: "ES", data: { [name]: es, overview: `Sinopsis de España, la ${id}.` } },
      ...(mx ? [{ iso_639_1: "es", iso_3166_1: "MX", data: { [name]: mx.t, overview: mx.o } }] : [])] } } : {}),
    ...(append.includes("alternative_titles") ? { alternative_titles: { [tv ? "results" : "titles"]: alt.map(([c, title]) => ({ iso_3166_1: c, title, type: "" })) } } : {}),
  };
}
const poster = { from: "#3b4863", to: "#0b0e16", emoji: "🎬" };
const mia = (id, tmdbId, status = "watched", extra = {}) => ({ id, type: "movie", title: DB[tmdbId][2], year: 1990, tmdbId, status, genre: "Comedia", synopsis: `Sinopsis de España, la ${tmdbId}.`, img: `https://image.tmdb.org/t/p/w342/es${tmdbId}.jpg`, addedAt: id, rating: 4, note: "mi nota", poster, ...extra });
const LIB = [
  ...Object.keys(DB).map((k) => mia(Number(k), k)),
  { ...mia(50, 1), id: 50, type: "series", tmdbId: 50, title: TVDB[50][2], status: "watching", seasons: [{ eps: 7, watched: 3 }] },
  mia(60, 2, "skipped"), { ...mia(61, 4), id: 61, tmdbId: undefined, title: "Apuntada a mano" }, { ...mia(62, 6), id: 62, tmdbId: 999, title: "Borrada de TMDB" },
  // muchas: van de 20 en 20
  ...Array.from({ length: 30 }, (_, n) => ({ ...mia(100 + n, 1), id: 100 + n, tmdbId: 1000 + n, title: `España ${n}` })),
];
for (let n = 0; n < 30; n++) DB[1000 + n] = [`Original ${n}`, "en", `España ${n}`, { t: `Latina ${n}`, o: "x" }];

async function open(timezoneId, { lib = LIB, country, corte = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, timezoneId, locale: "es-419" });
  await ctx.route(/api\.themoviedb\.org/, (r) => {
    if (corte.on) return r.abort();
    const u = new URL(r.request().url());
    const q = u.searchParams;
    const lang = q.get("language");
    const append = q.get("append_to_response") || "";
    pedido.push({ path: u.pathname, lang, append });
    const [, kind, id] = /\/3\/(tv|movie)\/(\d+)$/.exec(u.pathname) || [];
    if (id) {
      if (!(kind === "tv" ? TVDB : DB)[id]) return r.fulfill({ status: 404, json: {} });
      return r.fulfill({ json: sheet(id, lang, append, kind === "tv", q.get("include_video_language") || "") });
    }
    const all = Object.keys(DB).filter((k) => k < 100).map((k) => row(k, lang, false));
    if (/search\/multi/.test(u.pathname)) return r.fulfill({ json: { results: [...all.filter((x) => lang === "es-ES" || x.id !== 1), row(50, lang, true)] } }); // «Mi pobre angelito», en otra página de la de allí
    if (/trending\/all/.test(u.pathname)) return r.fulfill({ json: { results: q.get("page") === "1" ? all.filter((x) => lang === "es-ES" || x.id !== 2) : [] } });
    if (/discover\/movie/.test(u.pathname) && q.get("region") && q.get("with_release_type") === "2|3") return r.fulfill({ json: { results: all } });
    r.fulfill({ json: { results: [] } });
  });
  await ctx.route("**/image.tmdb.org/**", (r) => r.fulfill({ contentType: "image/png", body: PNG }));
  await ctx.route(/(tvmaze|itunes\.apple)/, (r) => r.abort());
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(PAGE);
  await page.getByRole("button", { name: /Entrar a la sala/ }).waitFor();
  await page.waitForTimeout(200);
  await page.evaluate(([lib, country]) => {
    const s = (k, v) => localStorage.setItem(`butaca:${k}`, typeof v === "string" ? v : JSON.stringify(v));
    s("lib:v1", lib); s("welcome:v1", "1"); s("tour:v1", "1"); s("tmdb-key", "k");
    if (country) s("country:v1", { code: country, auto: false }); else localStorage.removeItem("butaca:country:v1");
  }, [lib, country]);
  pedido.length = 0;
  await page.reload();
  await page.getByRole("navigation").waitFor();
  return { ctx, page, errors };
}
const lib = (page) => page.evaluate(() => Object.fromEntries(JSON.parse(localStorage.getItem("butaca:lib:v1")).map((i) => [i.id, i])));
const listo = (page, tl) => page.waitForFunction((tl) => JSON.parse(localStorage.getItem("butaca:lib:v1")).filter((i) => i.tmdbId && i.status !== "skipped").every((i) => i.tl === tl), tl, { timeout: 15000 });

// ─── 1. tu videoteca, al actualizar desde la 1.17 en México ───
{
  const { ctx, page, errors } = await open("America/Mexico_City");
  const ask = page.getByRole("dialog", { name: "Tu país" });
  await ask.waitFor();
  await page.waitForTimeout(400);
  ok("1. hasta que no dices tu país, no se toca ningún título", Object.values(await lib(page)).every((i) => !i.tl));
  await ask.getByRole("button", { name: "México" }).click();
  await listo(page, "MX");
  await page.getByText(/títulos de tu videoteca, ya con el nombre de Latinoamérica/).waitFor();
  const L = await lib(page);
  const t = (id) => L[id].title;
  ok("   «Solo en casa» → «Mi pobre angelito», con su sinopsis y su carátula", t(1) === "Mi pobre angelito" && L[1].synopsis === "Kevin (LatAm)." && L[1].img.endsWith("/mx1.jpg"));
  ok("   «Jungla de cristal» → «Duro de matar» (sin sinopsis de allí: se queda la que había)", t(2) === "Duro de matar" && L[2].synopsis === "Sinopsis de España, la 2.");
  ok("   si allí se llama como el original: «Batman Begins»", t(3) === "Batman Begins");
  ok("   si no hay nada de allí, el original en inglés, no el de España", t(4) === "Weird Movie");
  ok("   si solo está como título alternativo: «Amigos intocables»", t(5) === "Amigos intocables");
  ok("   en francés y sin nada de allí: el de España, que se entiende", t(6) === "Una peli francesa");
  ok("   una coreana se lee: «Parásitos»", t(7) === "Parásitos");
  ok("   «A todo gas» → «Rápido y furioso»", t(8) === "Rápido y furioso");
  ok("   también las series: «Rompiendo todo»", t(50) === "Rompiendo todo");
  ok("   notas, estrellas, estado y capítulos, intactos", Object.values(L).every((i) => i.rating === 4 && i.note === "mi nota") && L[50].seasons[0].watched === 3 && L[1].status === "watched" && Object.keys(L).length === LIB.length);
  ok("   más de 20: todas", Array.from({ length: 30 }, (_, n) => t(100 + n) === `Latina ${n}`).every(Boolean));
  ok("   la apuntada a mano y la que ya no está en TMDB, como estaban", t(61) === "Apuntada a mano" && t(62) === "Borrada de TMDB");
  ok("   lo que no te interesa no gasta datos", !L[60].tl && t(60) === "Jungla de cristal");
  const n = pedido.length;
  await page.reload();
  await page.getByRole("navigation").waitFor();
  await page.waitForTimeout(700);
  ok("   al volver a abrir no se repite", pedido.filter((p) => p.append.startsWith("translations")).length <= n && !pedido.slice(n).some((p) => p.append.startsWith("translations")));

  // vuelta a España: los de aquí
  await page.getByRole("navigation").getByRole("button", { name: "Stats" }).click();
  await page.getByRole("combobox", { name: "Tu país" }).selectOption("ES");
  await listo(page, "ES");
  const E = await lib(page);
  ok("2. si te mudas a España, vuelven los de España", E[1].title === "Solo en casa" && E[8].title === "A todo gas" && E[1].img.endsWith("/es1.jpg") && E[50].title === "Rompiendo Algo España");
  ok("   sin errores", errors.length === 0);
  if (errors.length) console.log(errors);
  await ctx.close();
}

// ─── 3. buscar, Descubrir, Novedades y la ficha ───
{
  const { ctx, page, errors } = await open("America/Argentina/Buenos_Aires", { lib: [{ ...mia(61, 4), id: 61, tmdbId: undefined, title: "Apuntada a mano" }], country: "AR" });
  await page.getByRole("navigation").getByRole("button", { name: /Añadir/ }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("angelito");
  await page.getByText("Mi pobre angelito").waitFor();
  const res = await page.getByRole("dialog").innerText();
  ok("3. el buscador enseña los de allí", ["Mi pobre angelito", "Duro de matar", "Batman Begins", "Weird Movie", "Rápido y furioso", "Rompiendo todo"].every((x) => res.includes(x)) && !/Solo en casa|Jungla|A todo gas|rarita/.test(res));
  await page.screenshot({ path: "shot41-buscar.png" });
  await page.getByText("Mi pobre angelito").click();
  await page.getByText("Ver tráiler").waitFor();
  const ficha = await page.getByRole("dialog").last().innerText();
  ok("   la ficha, con su sinopsis", ficha.includes("Mi pobre angelito") && ficha.includes("Kevin (LatAm).") && !ficha.includes("España"));
  await page.getByText("Ver tráiler").click();
  ok("   y el tráiler doblado allí, no el de España", (await page.locator('iframe[src*="dobladolatino"]').count()) === 1);
  await page.evaluate(() => history.back());
  await page.waitForTimeout(400);
  const fa = await page.getByRole("link", { name: /FilmAffinity/ }).getAttribute("href");
  ok("   FilmAffinity, el de su país y con su título", fa.includes("filmaffinity.com/ar/") && fa.includes("Mi%20pobre%20angelito"));
  await page.evaluate(() => history.back()); await page.waitForTimeout(400);
  if (await page.getByRole("dialog").count()) { await page.evaluate(() => history.back()); await page.waitForTimeout(400); }
  await page.getByText("🗓️ Novedades").click();
  const d = page.getByRole("dialog", { name: "Novedades" });
  await d.getByRole("tab", { name: "Pelis" }).click();
  await d.getByText("Mi pobre angelito").first().waitFor();
  const nov = await d.innerText();
  ok("   Novedades también, incluso el que solo es título alternativo", /Duro de matar/.test(nov) && /Amigos intocables/.test(nov) && !/Solo en casa|Jungla|A todo gas|Intocable\n/.test(nov));
  const fichas = pedido.filter((p) => /\/movie\/\d+$/.test(p.path) && p.append.includes("release_dates"));
  ok("   y solo pide las traducciones de las que no tiene claras (gasta menos datos)", fichas.some((p) => p.append.includes("translations")) && fichas.some((p) => !p.append.includes("translations")));
  await page.evaluate(() => history.back()); await page.waitForTimeout(400);
  await page.getByText("Descubrir").first().click();
  await page.getByText(/Mi pobre angelito|Duro de matar|Batman Begins|Weird Movie|Amigos|Una peli francesa|Parásitos|Rápido y furioso/).first().waitFor();
  await page.waitForTimeout(500);
  const deck = await page.getByRole("dialog").last().innerText();
  ok("   y Descubrir", !/Solo en casa|Jungla|A todo gas|rarita|Batman Inicia/.test(deck));
  ok("   sin errores", errors.length === 0);
  if (errors.length) console.log(errors);
  await ctx.close();
}

// ─── 3 bis. en Estados Unidos los títulos alternativos son en inglés: no valen ───
{
  DB[9] = ["Artificial", "en", "Artificial España", null, [["US", "Someone's Artificial"], ["MX", "Artificial MX"]]];
  const { ctx, page } = await open("America/New_York", { lib: [mia(1, 9)], country: "US" });
  await listo(page, "MX");
  ok("3 bis. en EE. UU., el de México, no el alternativo en inglés", (await lib(page))[1].title === "Artificial MX");
  delete DB[9];
  await ctx.close();
}

// ─── 4. sin red a medias: sigue otro día ───
{
  const corte = { on: true };
  const { ctx, page } = await open("America/Lima", { country: "PE", corte });
  await page.waitForTimeout(600);
  ok("4. sin red no se pierde nada: los títulos se quedan como estaban", Object.values(await lib(page)).every((i) => !i.tl && i.title));
  corte.on = false;
  await page.reload();
  await listo(page, "MX");
  ok("   y al volver la red, se ponen", (await lib(page))[1].title === "Mi pobre angelito");
  await ctx.close();
}

// ─── 5. en España, nada de esto ───
{
  const { ctx, page } = await open("Europe/Madrid");
  await page.waitForTimeout(700);
  ok("5. en España no pregunta, no cambia títulos y no pide nada de Latinoamérica", (await page.getByRole("dialog").count()) === 0 && Object.values(await lib(page)).every((i) => !i.tl)
    && (await lib(page))[1].title === "Solo en casa" && !pedido.some((p) => p.lang === "es-MX" || p.append.startsWith("translations")));
  await ctx.close();
}
await browser.close();
console.log(fallos ? `\n${fallos} fallo(s)` : "\nTodo en orden");
process.exit(fallos ? 1 : 0);
