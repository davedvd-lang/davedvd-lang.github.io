// Novedades: qué se estrena.
//
// Idea del usuario («ya no sé qué series hay o qué series salen»): una sección con
// lo nuevo, como la de su antiguo centro multimedia. Series: lo que sale de TUS
// series, estrenos de la semana (series y temporadas nuevas) y próximamente. Pelis:
// cines en España, nuevas en plataformas y próximos estrenos. Hoy = jue 17 dic 2026.
import { PAGE } from "./server.mjs";
import { chromium } from "playwright-core";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);
const FILE_URL = PAGE;
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
let fallos = 0;
const ok = (label, cond) => { if (!cond) fallos++; console.log(`${cond ? "✓" : "✗ FALLO"} ${label}`); };

const tvResult = (id, name, poster = `/t${id}.jpg`) => ({ id, name, first_air_date: "2026-01-01", overview: `Sinopsis de ${name}.`, vote_average: 8, poster_path: poster });
// las NUEVAS se piden por fecha de estreno; las que emiten, aparte. 60 semanales y diarias
// (sin nada que estrenar) copan esta segunda lista: con la 1.13 dejaban fuera los estrenos
const NUEVAS = [
  { ...tvResult(1001, "Materia oscura"), first_air_date: "2026-12-19" }, { ...tvResult(1003, "Lejana"), first_air_date: "2027-01-20" },
  tvResult(1005, "Sin Carátula", null), { ...tvResult(1006, "Harry Potter"), first_air_date: "2026-12-25" }, { ...tvResult(1007, "각성"), first_air_date: "2027-01-15" },
];
const EMITEN = [...Array.from({ length: 58 }, (_, i) => tvResult(5000 + i, `Culebrón ${i}`)), tvResult(1004, "Vieja"), tvResult(1002, "The Bear")];
const flat = (name) => ({ "watch/providers": { results: { ES: { flatrate: [{ provider_name: name }] } } } });
const es = (kinds) => ({ "watch/providers": { results: { US: { flatrate: [{ provider_name: "Hulu", display_priority: 0 }] }, ES: kinds } } });
const TV = {
  1001: { status: "Returning Series", seasons: [{ season_number: 1, air_date: "2026-12-19" }], ...flat("Apple TV+") },
  1002: { status: "Returning Series", seasons: [{ season_number: 0, air_date: "2020-01-01" }, { season_number: 1, air_date: "2022-06-23" }, { season_number: 4, air_date: "2026-12-15" }],
    last_episode_to_air: { season_number: 4, episode_number: 1, air_date: "2026-12-15" }, ...flat("Disney Plus") },
  1003: { status: "In Production", seasons: [{ season_number: 1, air_date: "2027-01-20" }] },
  1004: { status: "Ended", seasons: [{ season_number: 1, air_date: "2019-01-01" }, { season_number: 2, air_date: "2021-03-01" }] },
  1006: { status: "In Production", seasons: [{ season_number: 1, air_date: null }], ...flat("HBO Max") }, // la temporada aún sin fecha
  1007: { status: "In Production", seasons: [{ season_number: 1, air_date: "2027-01-15" }], ...flat("MGM Plus Amazon Channel") },
  1008: { status: "In Production", next_episode_to_air: { season_number: 1, episode_number: 1, air_date: "2026-12-20" } },
  95396: { status: "Returning Series", last_episode_to_air: { season_number: 2, episode_number: 3, air_date: "2026-12-11" },
    next_episode_to_air: { season_number: 2, episode_number: 4, air_date: "2026-12-18" },
    // la principal, no la primera de la lista ni una variante
    ...es({ flatrate: [{ provider_name: "Apple TV Plus Amazon Channel", display_priority: 1 }, { provider_name: "Otra", display_priority: 40 }, { provider_name: "Apple TV+", display_priority: 9 }] }) },
  67070: { status: "Returning Series", last_episode_to_air: { season_number: 2, episode_number: 6, air_date: "2019-04-08" },
    next_episode_to_air: { season_number: 3, episode_number: 1, air_date: "2027-01-05" },
    ...es({ ads: [{ provider_name: "RTVE Play", display_priority: 5 }] }) }, // sin suscripción: la gratuita
  70523: { status: "Ended", last_episode_to_air: { season_number: 3, episode_number: 8, air_date: "2020-06-27" }, next_episode_to_air: null },
};
const movie = (id, title, release = "2026-12-01") => ({ id, title, release_date: release, overview: `Sinopsis de ${title}.`, vote_average: 7, poster_path: `/m${id}.jpg` });
const esDates = (...ds) => ({ release_dates: { results: [{ iso_3166_1: "ES", release_dates: ds.map(([type, date]) => ({ type, release_date: `${date}T00:00:00.000Z` })) }] } });
const esDate = (type, date) => esDates([type, date]);
const MOVIE = {
  2001: esDate(3, "2026-12-12"),
  2002: esDate(3, "2027-01-09"),
  2003: { ...esDate(4, "2026-12-12"), ...flat("Netflix") },
  2004: esDate(4, "2026-12-14"),
  2005: esDates([3, "1994-10-28"], [3, "2026-12-16"]), // reestreno
  2006: esDates([2, "2026-10-10"], [3, "2027-01-15"]), // pase limitado en octubre, cines en enero
};
let discoverCalls = 0;
let tvDetailCalls = {};
const tvParams = {};
let enVuelo = 0, maxEnVuelo = 0, rebotes = 0;

async function newCtx({ key = true, offline = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  if (key) await ctx.addInitScript(() => { if (!localStorage.getItem("butaca:tmdb-key")) localStorage.setItem("butaca:tmdb-key", "k"); });
  await ctx.route(/api\.themoviedb\.org\/3\/discover\/tv/, (r) => {
    if (offline) return r.abort();
    discoverCalls++;
    const u = new URL(r.request().url());
    const page = Number(u.searchParams.get("page"));
    const nuevas = u.searchParams.has("first_air_date.gte");
    tvParams[nuevas ? "nuevas" : "emiten"] = u.searchParams;
    r.fulfill({ json: { results: nuevas ? (page === 1 ? NUEVAS : []) : EMITEN.slice((page - 1) * 20, page * 20) } });
  });
  await ctx.route(/api\.themoviedb\.org\/3\/discover\/movie/, (r) => {
    if (offline) return r.abort();
    discoverCalls++;
    const p = new URL(r.request().url()).searchParams;
    const type = p.get("with_release_type");
    const gte = p.get("release_date.gte");
    const results = type === "4" ? [movie(2003, "Peli Netflix"), movie(2004, "Sin Plataforma")]
      : gte === "2026-12-03" ? [movie(2001, "Estreno Cines"), movie(2005, "Reestreno", "1994-10-14")]
      : gte === "2026-12-21" ? [movie(2002, "Peli Futura", "2026-12-25"), movie(2006, "De Festival", "2026-09-01")] : [];
    r.fulfill({ json: { results } });
  });
  await ctx.route(/api\.themoviedb\.org\/3\/tv\/\d+(\?|$)/, async (r) => {
    if (offline) return r.abort();
    const u = new URL(r.request().url());
    const id = Number(u.pathname.split("/").pop());
    tvDetailCalls[id] = (tvDetailCalls[id] || 0) + 1;
    enVuelo++; maxEnVuelo = Math.max(maxEnVuelo, enVuelo);
    await new Promise((ok) => setTimeout(ok, 15));
    enVuelo--;
    // «demasiadas peticiones» la primera vez: hay que esperar y repetir, no perder la serie
    if (id === 1001 && !rebotes++) return r.fulfill({ status: 429, headers: { "retry-after": "1", "access-control-allow-origin": "*", "access-control-expose-headers": "retry-after" }, body: "{}" });
    const en = u.searchParams.get("language") === "en-US" ? { name: "Awakening" } : {};
    r.fulfill({ json: { genres: [{ name: "Drama" }], ...(TV[id] || { seasons: [] }), ...en } });
  });
  await ctx.route(/api\.themoviedb\.org\/3\/movie\/\d+(\?|$)/, (r) => {
    if (offline) return r.abort();
    const id = Number(new URL(r.request().url()).pathname.split("/").pop());
    r.fulfill({ json: { runtime: 110, genres: [{ name: "Drama" }], ...(MOVIE[id] || {}) } });
  });
  await ctx.route(/api\.themoviedb\.org\/3\/(trending|search)/, (r) => r.fulfill({ json: { results: [] } }));
  await ctx.route("**/image.tmdb.org/**", (r) => r.fulfill({ contentType: "image/png", body: PNG }));
  await ctx.route(/(tvmaze|itunes\.apple)/, (r) => r.abort());
  return ctx;
}

const poster = { from: "#3b4863", to: "#0b0e16", emoji: "📺" };
const serie = (id, title, tmdbId, status) => ({ id, type: "series", title, year: 2020, tmdbId, status, genre: "Drama", seasons: [{ eps: 8, watched: status === "watched" ? 8 : 3 }], addedAt: Date.now() - id, poster });
const LIB = [
  serie(1, "Severance", 95396, "watching"),
  serie(2, "Fleabag", 67070, "watched"),
  serie(3, "Dark", 70523, "watched"),
  serie(4, "The Bear", 1002, "watched"),
  // «No me interesa»: en los estrenos sale igual, con su etiqueta
  { ...serie(5, "Harry Potter", 1006, "skipped"), released: "2026-12-25" },
  { ...serie(6, "Descartada Nueva", 1008, "skipped"), released: "2026-12-20" }, // y aunque la búsqueda general no la traiga
  { ...serie(7, "Descartada Vieja", 1009, "skipped"), released: "2019-01-01" },
];

// ─── 1. Series ───
const ctx = await newCtx();
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.clock.setFixedTime(new Date("2026-12-17T12:00:00"));
await page.goto(FILE_URL);
// espera a que la app haya arrancado (vacía): si se escribe mientras monta, su primer
// guardado —la videoteca vacía— pisa los datos de prueba
await page.getByRole("button", { name: /Entrar a la sala/ }).waitFor();
await page.waitForTimeout(200);
await page.evaluate((lib) => { localStorage.setItem("butaca:lib:v1", JSON.stringify(lib)); localStorage.setItem("butaca:welcome:v1", "1");
  // ficha guardada por la 1.9, aún sin plataforma: debe pedirse otra vez, no esperar 20 h
  localStorage.setItem("butaca:airing:v1", JSON.stringify({ 95396: { ts: new Date("2026-12-17T11:00:00").getTime(), ended: false, last: null, next: null } })); }, LIB);
await page.reload();
await page.waitForTimeout(700);
ok("1. en Hoy, el botón «🗓️ Novedades»", (await page.getByText("🗓️ Novedades").count()) === 1);
await page.getByText("🗓️ Novedades").click();
await page.getByRole("region", { name: "Estrenos de esta semana" }).waitFor();
await page.waitForTimeout(200);
const dlg = page.getByRole("dialog", { name: "Novedades" });
ok("   se abre la pantalla de Novedades", (await dlg.count()) === 1);
ok("   pide las nuevas por su fecha de estreno, [hace 7 días, +45], sin realities/programas", tvParams.nuevas?.get("first_air_date.gte") === "2026-12-10" && tvParams.nuevas?.get("first_air_date.lte") === "2027-01-31" && /10767/.test(tvParams.nuevas?.get("without_genres") || ""));
ok("   y las que emiten, solo si se pueden ver en España", tvParams.emiten?.get("air_date.gte") === "2026-12-10" && tvParams.emiten?.get("watch_region") === "ES");
ok(`   en fila: nunca más de 8 peticiones a la vez (máx. ${maxEnVuelo})`, maxEnVuelo <= 8);

const tuyas = dlg.getByRole("region", { name: "De tus series" });
const t = (await tuyas.textContent()) || "";
ok("   De tus series: «Severance · T2·E4 · Apple TV+ · Mañana» (plataforma entre temporada y día)", t.replace(/\s/g, "").includes("SeveranceT2·E4AppleTV+·Mañana"));
ok("   …y T2·E3 salió el «vie 11»", t.replace(/\s/g, "").includes("SeveranceT2·E3AppleTV+·vie11"));
ok("   Fleabag (ya vista) vuelve: «Vuelve · T3» el 5 ene, en RTVE Play (gratis)", t.replace(/\s/g, "").includes("FleabagVuelve·T3RTVEPlay·5ene"));
ok("   la principal: ni variantes «Channel» ni las de otro país", !/Channel|Otra|Hulu/.test(t));
ok("   The Bear (vista) también vuelve: «Vuelve · T4»", t.replace(/\s/g, "").includes("TheBearVuelve·T4"));
ok("   Dark (terminada) no sale", !t.includes("Dark"));
ok("   ni las que no te interesan", !/Harry|Descartada/.test(t));

const semana = dlg.getByRole("region", { name: "Estrenos de esta semana" });
const s = ((await semana.textContent()) || "").replace(/\s/g, "");
ok("   Esta semana: «Materia oscura · Serie nueva · Apple TV+ · sáb 19»", s.includes("MateriaoscuraSerienuevaAppleTV+·sáb19"));
ok("   The Bear: «Temporada 4 · Disney+ · mar 15», sin que la tapen 58 culebrones, y marcada como tuya", s.includes("TheBearTemporada4Disney+·mar15") && /TheBear.*Vista/.test(s));
const pronto = ((await dlg.getByRole("region", { name: "Próximamente", exact: true }).textContent()) || "").replace(/\s/g, "");
ok("   Próximamente: Lejana, el 20 ene (sin plataforma conocida, no se inventa)", pronto.includes("LejanaSerienueva20ene"));
ok("   Harry Potter sale aunque no te interese, con su etiqueta y su fecha", /HarryPotterSerienuevaHBOMax·25dicNomeinteresa/.test(pronto));
ok("   «각성» se lee: «Awakening», y «MGM Plus Amazon Channel» cabe: «MGM+ en Prime»", pronto.includes("AwakeningSerienuevaMGM+enPrime·15ene"));
ok("   otra que no te interesa y la búsqueda no trae: también, esta semana", /DescartadaNuevaSerienuevadom20Nomeinteresa/.test(s));
const todo = (await dlg.textContent()) || "";
ok("   sin repetidas ni culebrones", (todo.match(/Harry Potter/g) || []).length === 1 && !todo.includes("Culebrón") && !todo.includes("Descartada Vieja"));
ok("   sin la vieja ni la que no tiene carátula", !todo.includes("Vieja") && !todo.includes("Sin Carátula"));
await page.screenshot({ path: "shot28-series.png" });

// tocar una abre su ficha; «atrás» vuelve a Novedades
await semana.getByRole("button", { name: /Materia oscura/ }).click();
await page.waitForTimeout(700);
ok("2. tocar «Materia oscura» abre su ficha", (await page.getByRole("button", { name: "Cerrar ficha" }).count()) === 1);
await page.evaluate(() => history.back());
await page.waitForTimeout(450);
ok("   «atrás» cierra la ficha y sigues en Novedades", (await page.getByRole("button", { name: "Cerrar ficha" }).count()) === 0 && (await dlg.count()) === 1);

// ─── 3. Pelis ───
await dlg.getByRole("tab", { name: "Pelis" }).click();
await page.waitForTimeout(300);
const cines = ((await dlg.getByRole("region", { name: "En cines", exact: true }).textContent()) || "").replace(/\s/g, "");
ok("3. En cines: «Estreno Cines», con su fecha en España (sáb 12)", cines.includes("EstrenoCinesCinessáb12"));
const plat = ((await dlg.getByRole("region", { name: "Nuevas en plataformas" }).textContent()) || "").replace(/\s/g, "");
ok("   Nuevas en plataformas: «Peli Netflix · Netflix»", plat.includes("PeliNetflixStreamingsáb12·Netflix"));
ok("   sin la que no está en ninguna plataforma", !plat.includes("SinPlataforma"));
const prox = ((await dlg.getByRole("region", { name: "Próximamente en cines" }).textContent()) || "").replace(/\s/g, "");
ok("   Próximamente en cines: la fecha de España (9 ene), no la de EE. UU. (25 dic)", prox.includes("PeliFuturaCines9ene"));
ok("   un reestreno sale con la fecha de ahora (Ayer), no con la de 1994", cines.includes("ReestrenoCinesAyer"));
ok("   una con pase limitado en octubre no se pierde: 15 ene", prox.includes("DeFestivalCines15ene"));
await page.screenshot({ path: "shot28-pelis.png" });

// ─── 4. caché: volver a abrir no vuelve a pedir nada ───
const antes = discoverCalls;
const severanceAntes = tvDetailCalls[95396];
await page.evaluate(() => history.back());
await page.waitForTimeout(450);
ok("4. «atrás» cierra Novedades", (await dlg.count()) === 0);
await page.getByText("🗓️ Novedades").click();
await page.waitForTimeout(800);
ok("   al volver a abrirla, sale de la caché (sin pedir de nuevo)", discoverCalls === antes && tvDetailCalls[95396] === severanceAntes);
ok("   sin errores de JS", errors.length === 0);
if (errors.length) console.log(errors);
await ctx.close();

// ─── TMDB falla a medias: se enseña lo que hay, pero no se guarda 6 h ───
{
  const c = await newCtx();
  let caido = true;
  await c.route(/\/3\/discover\/movie/, (r) => (caido ? r.abort() : r.fallback()));
  const p = await c.newPage();
  await p.clock.setFixedTime(new Date("2026-12-17T12:00:00"));
  await p.goto(FILE_URL + "?demo");
  await p.waitForTimeout(600);
  const abrirPelis = async () => {
    await p.getByRole("button", { name: "Abrir Novedades" }).click();
    await p.waitForTimeout(900);
    await p.getByRole("dialog", { name: "Novedades" }).getByRole("tab", { name: "Pelis" }).click();
    await p.waitForTimeout(300);
  };
  await abrirPelis();
  ok("   fallo a medias: Pelis lo dice en vez de quedarse en blanco", (await p.getByText(/no hay estrenos de pelis/).count()) === 1);
  caido = false;
  await p.getByRole("button", { name: "Cerrar Novedades" }).click();
  await p.waitForTimeout(450);
  await abrirPelis();
  ok("   y al volver a entrar ya salen (no se guardó la lista coja)", (await p.getByText("Estreno Cines").count()) === 1);
  await c.close();
}

// ─── 5. sin conexión y sin clave ───
{
  const c = await newCtx({ offline: true });
  const p = await c.newPage();
  await p.goto(FILE_URL + "?demo");
  await p.waitForTimeout(600);
  await p.getByText("🗓️ Novedades").click();
  await p.waitForTimeout(800);
  ok("5. sin conexión: lo dice", (await p.getByText(/no hay conexión con TMDB/).count()) === 1);
  await c.close();
}
{
  const c = await newCtx({ key: false });
  const p = await c.newPage();
  await p.goto(FILE_URL + "?demo");
  await p.waitForTimeout(600);
  ok("   sin TMDB (web sin clave): no aparece el botón", (await p.getByText("🗓️ Novedades").count()) === 0);
  await c.close();
}

await browser.close();
console.log(fallos ? `\n${fallos} fallo(s)` : "\ntodo en verde");
process.exit(fallos ? 1 : 0);
