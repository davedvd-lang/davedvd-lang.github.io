// Tu país (31 dic 2026): 7 de cada 10 instalaciones son de fuera de España, y la app solo
// enseñaba estrenos y plataformas de aquí. El usuario: «que cada país pueda ver sus
// estrenos»; y al verlo: que se PREGUNTE entre los 3 o 4 probables, que los países pequeños
// puedan SUMAR otro, y los títulos de allí («en Latinoamérica no les gustan los títulos
// españoles»; esto último, en smoke41). Hoy = jue 17 dic 2026.
import { PAGE } from "./server.mjs";
import { chromium } from "playwright-core";
import { likelyCountries } from "../src/country.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
let fallos = 0;
const ok = (label, cond) => { if (!cond) fallos++; console.log(`${cond ? "✓" : "✗ FALLO"} ${label}`); };

// ─── 0. de la zona horaria al país ───
const casos = [["America/Argentina/Buenos_Aires", "es-AR", "AR"], ["America/Santiago", "es-419", "CL"], ["America/Bogota", "es-US", "CO"], ["America/Mexico_City", "es-MX", "MX"],
  ["America/Lima", "es", "PE"], ["America/Santo_Domingo", "es", "DO"], ["America/El_Salvador", "es", "SV"], ["America/Montevideo", "es", "UY"], ["America/Caracas", "es", "VE"],
  ["America/New_York", "es-US", "US"], ["America/Puerto_Rico", "es", "PR"], ["Europe/Madrid", "es-ES", "ES"], ["Atlantic/Canary", "es-ES", "ES"],
  ["Europe/Paris", "es-ES", "ES"], ["UTC", "en-US", "ES"], ["", "es-PE", "PE"], [undefined, undefined, "ES"]];
const mal = casos.filter(([z, l, c]) => likelyCountries(z, l).best !== c);
ok(`0. el más probable sale de la zona horaria (${casos.length} casos); de viaje en París o sin saberlo, España${mal.length ? ` — mal: ${JSON.stringify(mal)}` : ""}`, !mal.length);
const op = (z, l) => likelyCountries(z, l).options.join(" ");
ok("   y se ofrecen los vecinos: 2, 3 o 4", op("America/Montevideo", "es") === "UY AR PY BR" && op("America/La_Paz", "es") === "BO PE PY CL" && op("America/Sao_Paulo", "es-UY") === "UY BR AR PY"
  && op("Europe/Paris", "es-ES") === "ES FR" && op("Europe/Madrid", "es-ES") === "ES" && op("UTC", "en-US") === "ES MX AR CO");

const flat = (m) => ({ "watch/providers": { results: Object.fromEntries(Object.entries(m).map(([c, n]) => [c, { flatrate: [{ provider_name: n, display_priority: 1 }] }])) } });
const dates = (m) => ({ release_dates: { results: Object.entries(m).map(([c, [type, d]]) => ({ iso_3166_1: c, release_dates: [{ type, release_date: `${d}T00:00:00.000Z` }] })) } });
const peli = (id, title, release = "2026-12-01") => ({ id, title, release_date: release, overview: `Sinopsis de ${title}.`, vote_average: 7, poster_path: `/m${id}.jpg` });
const MOVIE = {
  1: { ...dates({ ES: [3, "2026-12-12"], AR: [3, "2026-12-17"] }), ...flat({}) },
  2: dates({ AR: [3, "2026-12-10"] }), 3: dates({ AR: [3, "2026-12-11"] }), 4: dates({ AR: [3, "2026-12-31"] }), 5: dates({ ES: [3, "2026-12-13"] }),
  6: { ...dates({ US: [4, "2026-12-05"] }), ...flat({ AR: "Flow", UY: "HBO Max", ES: "Filmin" }) },
  7: { ...dates({ US: [4, "2026-12-05"] }), ...flat({ ES: "Filmin" }) },
  8: dates({ US: [3, "2026-12-18"] }),
};
// (Argentina tiene de sobra; de verdad, 24)
const DE_SOBRA = Array.from({ length: 8 }, (_, n) => 20 + n);
for (const id of DE_SOBRA) MOVIE[id] = dates({ AR: [3, "2026-12-09"] });
MOVIE[4] = dates({ AR: [3, "2026-12-31"] });
MOVIE[2] = { release_dates: { results: [{ iso_3166_1: "AR", release_dates: [{ type: 2, release_date: "2026-12-10T00:00:00.000Z" }, { type: 3, release_date: "2026-12-30T00:00:00.000Z" }] }] } }; // pocas salas ahora, todas luego
MOVIE[9] = dates({ PY: [3, "2026-12-01"] });
const CINES = { ES: [peli(1, "En Todas"), peli(5, "Solo España")], AR: [peli(1, "En Todas"), peli(2, "Porteña"), peli(3, "Rosarina"), ...DE_SOBRA.map((id) => peli(id, `Relleno ${id}`))], UY: [] };
const SEV = { status: "Returning Series", next_episode_to_air: { season_number: 2, episode_number: 4, air_date: "2026-12-18" }, seasons: [{ season_number: 2, air_date: "2025-01-01" }],
  // como vienen de verdad: primero quien revende, y la misma con varios nombres
  "watch/providers": { results: {
    ES: { flatrate: [{ provider_name: "Movistar Plus+ Ficción Total ", display_priority: 8 }, { provider_name: "HBO Max", display_priority: 19 }, { provider_name: "HBO Max Amazon Channel", display_priority: 87 }] },
    AR: { flatrate: [{ provider_name: "MovistarTV", display_priority: 8 }, { provider_name: "Netflix", display_priority: 30 }, { provider_name: "Netflix Standard with Ads", display_priority: 42 }] },
    UY: { flatrate: [{ provider_name: "HBO Max", display_priority: 6 }] } } } };
const poster = { from: "#3b4863", to: "#0b0e16", emoji: "📺" };
const LIB = [{ id: 1, type: "series", title: "Severance", year: 2022, tmdbId: 95396, status: "watching", genre: "Drama", synopsis: "Oficina.", seasons: [{ eps: 9, watched: 2 }], addedAt: 1, poster },
  { id: 2, type: "series", title: "Lost Allí", year: 2004, tmdbId: 77, status: "watching", genre: "Drama", synopsis: "Isla.", seasons: [{ eps: 9, watched: 2 }], addedAt: 2, poster }];

let lento = 0; // ms de más por consulta
async function open(timezoneId, { before } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, timezoneId, locale: "es-419" });
  const pedido = [];
  await ctx.route(/api\.themoviedb\.org/, async (r) => {
    if (lento) await new Promise((ok) => setTimeout(ok, lento));
    const u = new URL(r.request().url());
    const q = u.searchParams;
    const [, kind, id] = /\/3\/(tv|movie)\/(\d+)$/.exec(u.pathname) || [];
    if (kind === "tv") return r.fulfill({ json: id === "77" ? { ...SEV, next_episode_to_air: null, ...flat({ AR: "Flow" }) } : SEV });
    if (kind === "movie") return r.fulfill({ json: { runtime: 100, genres: [{ name: "Drama" }], ...MOVIE[id] } });
    if (/discover/.test(u.pathname)) pedido.push(Object.fromEntries(q));
    let results = [];
    if (/discover\/movie/.test(u.pathname)) {
      const region = q.get("region");
      if (q.get("with_release_type") === "4") results = region ? [] : [peli(6, "Digital Aquí"), peli(7, "Digital Solo España")];
      else if (!region) results = [peli(8, "Del Mundo", "2026-12-18"), peli(1, "En Todas", "2026-12-12")];
      else if (q.get("release_date.gte") > "2026-12-17") results = region === "AR" ? [peli(4, "Nochevieja"), peli(2, "Porteña")] : [];
      else if (q.get("release_date.lte") < "2026-12-06") results = region === "PY" ? [peli(9, "Gorda de hace 16 días")] : [];
      else results = CINES[region] || [];
    }
    r.fulfill({ json: { results } });
  });
  await ctx.route("**/image.tmdb.org/**", (r) => r.fulfill({ contentType: "image/png", body: PNG }));
  await ctx.route(/(tvmaze|itunes\.apple)/, (r) => r.abort());
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.setFixedTime(new Date("2026-12-17T15:00:00Z"));
  await page.goto(PAGE);
  await page.getByRole("button", { name: /Entrar a la sala/ }).waitFor();
  await page.waitForTimeout(200);
  await page.evaluate(([lib, before]) => {
    const s = (k, v) => localStorage.setItem(`butaca:${k}`, typeof v === "string" ? v : JSON.stringify(v));
    s("lib:v1", lib); s("welcome:v1", "1"); s("tour:v1", "1"); s("tmdb-key", "k");
    for (const [k, v] of Object.entries(before || {})) s(k, v);
  }, [LIB, before]);
  if (before) await page.evaluate(() => localStorage.removeItem("butaca:country:v1")); // como quien viene de la 1.17
  await page.reload();
  await page.getByText("¿Qué toca hoy?").waitFor();
  return { ctx, page, errors, pedido };
}
const novedades = async (page) => { await page.getByText("🗓️ Novedades").click(); const d = page.getByRole("dialog", { name: "Novedades" }); await d.getByRole("region", { name: "De tus series" }).getByText("Severance").waitFor(); await page.waitForTimeout(300); return d; };
const texto = async (d, name) => ((await d.getByRole("region", { name, exact: true }).textContent().catch(() => "")) || "").replace(/\s/g, "");
const pelis = async (page, d) => { await d.getByRole("tab", { name: "Pelis" }).click(); await d.getByRole("region").first().waitFor(); await page.waitForTimeout(300); };

// ─── 1. Argentina, viniendo de la 1.17 con datos de España guardados ───
{
  const ts = new Date("2026-12-17T14:00:00Z").getTime();
  const { ctx, page, errors, pedido } = await open("America/Argentina/Buenos_Aires", { before: {
    "news:v2": { ts, day: "2026-12-17", data: { series: [], movies: { cinema: [{ item: { ...peli(5, "Solo España"), type: "movie", tmdbId: 5, poster }, date: "2026-12-13", provider: "" }], streaming: [], soon: [] } } },
    "airing:v1": { 95396: { ts, title: "Severance", on: "Movistar Plus+", last: null, next: { s: 2, e: 4, air: "2026-12-18", name: "" } } },
    "extras:v1": { "series:95396": { ts, data: { v: 2, providers: ["Movistar Plus+"], cast: ["Adam Scott"], director: "Dan Erickson", trailer: "", reviews: [] } } },
  } });
  const ask = page.getByRole("dialog", { name: "Tu país" });
  const chips = (await ask.getByRole("button").allTextContents()).map((t) => t.replace(/[^\p{L} ]/gu, "").trim()).filter(Boolean);
  ok("1. a quien ya tenía la app, con la hora de Buenos Aires, se le pregunta: los 4 probables", chips.join() === "Argentina,Uruguay,Paraguay,Chile");
  ok("   y «Otro país», con la lista entera", (await ask.getByRole("combobox", { name: "Otro país" }).locator("option").count()) === 35);
  await page.waitForTimeout(500);
  await page.screenshot({ path: "shot40-pregunta.png" });
  await ask.getByRole("button", { name: "Argentina" }).click();
  ok("   un toque y listo", (await ask.count()) === 0 && (await page.evaluate(() => JSON.parse(localStorage.getItem("butaca:country:v1")))).code === "AR");
  const d = await novedades(page);
  const pide = d.getByRole("combobox", { name: "Tu país" });
  ok("   Novedades es de Argentina, sin más preguntas", (await pide.inputValue()) === "AR" && (await d.getByRole("note").count()) === 0);
  ok("   Severance: en Netflix, no en la plataforma española que había guardada ni en quien la revende", (await texto(d, "De tus series")).includes("SeveranceT2·E4Netflix·"));
  await pelis(page, d);
  const cines = await texto(d, "En cines");
  ok("   En cines: los de Argentina, con su fecha (Hoy, no el 12 de España)", cines.includes("estrenosenArgentina") && cines.includes("EnTodasCinesHoy") && cines.includes("Porteña") && !cines.includes("SoloEspaña"));
  ok("   Próximamente: el del 31 en Argentina", (await texto(d, "Próximamente en cines")).includes("Nochevieja"));
  ok("   una que ya está en pocas salas y luego en todas sale una vez, no dos", cines.includes("PorteñaCines10dic") && !(await texto(d, "Próximamente en cines")).includes("Porteña"));
  const plat = await texto(d, "Nuevas en plataformas");
  ok("   En plataformas: lo que ya se ve en Argentina, sin inventar la fecha", plat.includes("DigitalAquíStreamingFlow") && !plat.includes("DigitalSoloEspaña"));
  ok("   con estrenos de sobra, ni «internacionales» ni propone sumar otro", (await d.getByRole("region", { name: "Estrenos internacionales" }).count()) === 0 && (await d.getByRole("group", { name: "Sumar otro país" }).count()) === 0);
  ok("   a TMDB no se le pide nada de España", pedido.length > 0 && pedido.every((q) => q.region !== "ES" && q.watch_region !== "ES"));
  ok("   teniendo de sobra, no va a buscar las de hace más de dos semanas", !pedido.some((q) => q["release_date.lte"] < "2026-12-06"));
  await page.screenshot({ path: "shot40-argentina.png" });

  // la ficha
  await page.evaluate(() => history.back());
  await page.waitForTimeout(450);
  await page.getByText("Severance").first().click();
  const ficha = page.getByRole("dialog").last();
  await ficha.getByText("En streaming:").waitFor();
  ok("   su ficha: Netflix (una vez, no también «with Ads») y MovistarTV detrás", /En streaming:\s*Netflix\s*MovistarTV\s*·/.test(await ficha.innerText()));
  await page.getByRole("button", { name: "Cerrar ficha" }).click();
  await page.waitForTimeout(450);

  // ─── 2. cambiar de país en Stats ───
  await page.getByRole("navigation").getByRole("button", { name: "Stats" }).click();
  await page.waitForTimeout(300);
  const st = page.getByRole("combobox", { name: "Tu país" });
  ok("2. en Stats, «Tu país»: Argentina", (await st.inputValue()) === "AR");
  await st.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "shot40-stats.png" });
  await st.selectOption("UY");
  await page.waitForTimeout(300);
  ok("   al cambiarlo, lo confirma", (await page.getByText("Ahora, estrenos y plataformas de Uruguay").count()) === 1);
  await page.getByRole("navigation").getByRole("button", { name: "Hoy" }).click();
  const u = await novedades(page);
  ok("   Severance pasa a HBO Max", (await texto(u, "De tus series")).includes("SeveranceT2·E4HBOMax"));
  ok("   lo elegiste tú: sin aviso", (await u.getByRole("note").count()) === 0);
  await pelis(page, u);
  const mundo = await texto(u, "Estrenos internacionales");
  ok("   Uruguay, sin estrenos apuntados: salen los internacionales y se dice", mundo.includes("sinfechaenUruguay") && mundo.includes("DelMundoInternacionalMañana") && (await u.getByRole("region", { name: "En cines", exact: true }).count()) === 0);
  await page.screenshot({ path: "shot40-uruguay.png" });

  const suma = u.getByRole("group", { name: "Sumar otro país" });
  ok("   y propone juntarlos con los de otro país cercano", /De Uruguay hay pocos/.test(await suma.innerText()) && /Argentina[\s\S]*Brasil[\s\S]*Chile/.test(await suma.innerText()));
  await suma.getByRole("button", { name: /Así está bien/ }).click();
  ok("   «Así está bien» la quita y no vuelve", (await suma.count()) === 0);
  await page.evaluate(() => { const k = "butaca:country:v1"; const c = JSON.parse(localStorage.getItem(k)); if (c.alone !== "UY") throw new Error("no guardado"); });
  await u.getByRole("combobox", { name: "Tu país" }).selectOption("PY");
  await u.getByRole("region", { name: "En cines", exact: true }).waitFor();
  ok("   en Paraguay, con pocas, la de hace 16 días sigue en cartelera; sin reestrenos", (await texto(u, "En cines")).includes("Gordadehace16díasCines1dic") && pedido.some((q) => q.region === "PY" && q["release_date.lte"] < "2026-12-06" && q["primary_release_date.gte"] > "2025-11"));
  ok("   y a ese país sí se lo vuelve a proponer", (await suma.count()) === 1);
  await u.getByRole("combobox", { name: "Tu país" }).selectOption("UY");
  await u.getByRole("region").first().waitFor();
  await page.waitForTimeout(300);
  await u.getByRole("combobox", { name: "Sumar otro país" }).selectOption("AR");
  await u.getByRole("region", { name: "En cines", exact: true }).waitFor();
  await page.waitForTimeout(300);
  const junto = await texto(u, "En cines");
  ok("   Uruguay + Argentina: salen los de Argentina, y dice que son de allí", /EnTodasCinesHoy·.{0,4}Argentina/.test(junto) && /PorteñaCines10dic·.{0,4}Argentina/.test(junto));
  const platU = await texto(u, "Nuevas en plataformas");
  ok("   lo de tu país manda: en Uruguay, HBO Max, no Flow", platU.includes("DigitalAquíStreamingHBOMax") && !platU.includes("Argentina") && !platU.includes("Flow"));
  ok("   ya no hay pregunta ni «internacionales»", (await suma.count()) === 0 && (await u.getByRole("region", { name: "Estrenos internacionales" }).count()) === 0);
  await page.waitForTimeout(2300);
  await page.screenshot({ path: "shot40-sumados.png" });
  await u.getByRole("tab", { name: "Series" }).click();
  ok("   en tus series, la plataforma del otro país lleva su bandera", (await u.getByRole("region", { name: "De tus series" }).count()) === 1 && (await texto(u, "De tus series")).includes("SeveranceT2·E4HBOMax·"));
  await page.evaluate(() => history.back());
  await page.waitForTimeout(450);
  await page.getByText("Lost Allí").first().click();
  const f2 = page.getByRole("dialog").last();
  await f2.getByText("En streaming en Argentina:").waitFor();
  ok("   en la ficha, si en Uruguay no está, dónde está en Argentina", (await f2.getByText("Flow", { exact: true }).count()) === 1);
  await page.getByRole("button", { name: "Cerrar ficha" }).click();
  await page.waitForTimeout(450);
  await novedades(page);
  await u.getByRole("combobox", { name: "Sumar otro país" }).selectOption("");
  await page.waitForTimeout(400);
  await pelis(page, u);
  ok("   y se puede quitar", (await u.getByRole("region", { name: "En cines", exact: true }).count()) === 0);

  // cambiar dentro de Novedades, y que aguante
  await u.getByRole("combobox", { name: "Tu país" }).selectOption("ES");
  await u.getByRole("region", { name: "En cines", exact: true }).waitFor();
  await page.waitForTimeout(300);
  const esp = await texto(u, "En cines");
  ok("3. cambiarlo dentro de Novedades la recarga: España, con sus fechas", esp.includes("SoloEspañaCinesdom13") && esp.includes("EnTodasCinessáb12") && !esp.includes("Porteña"));
  await page.reload();
  await page.getByText("¿Qué toca hoy?").waitFor();
  const e = await novedades(page);
  ok("   y al volver a abrir la app sigue en España, aunque el reloj sea de Buenos Aires", (await e.getByRole("combobox", { name: "Tu país" }).inputValue()) === "ES" && (await e.getByRole("note").count()) === 0);
  ok("   sin errores", errors.length === 0);
  if (errors.length) console.log(errors);
  await ctx.close();
}

// ─── 4. en España nada cambia ───
{
  const { ctx, page, errors, pedido } = await open("Europe/Madrid");
  const d = await novedades(page);
  ok("   Severance, en HBO Max: no en «Movistar Ficción Total», que la revende", (await texto(d, "De tus series")).includes("SeveranceT2·E4HBOMax·"));
  ok("4. con la hora de Madrid: España y sin aviso", (await d.getByRole("combobox", { name: "Tu país" }).inputValue()) === "ES" && (await d.getByRole("note").count()) === 0);
  await pelis(page, d);
  ok("   ni busca ni enseña nada de fuera", (await d.getByRole("region", { name: "Estrenos internacionales" }).count()) === 0 && pedido.filter((q) => q.with_release_type).every((q) => q.region === "ES"));
  ok("   sin errores", errors.length === 0);
  await ctx.close();
}

// ─── 4 bis. cambiar de país mientras aún carga: nada se mezcla ───
{
  const { ctx, page, errors } = await open("Europe/Madrid");
  lento = 150;
  await page.getByText("🗓️ Novedades").click();
  const d = page.getByRole("dialog", { name: "Novedades" });
  await page.waitForTimeout(200);
  await d.getByRole("combobox", { name: "Tu país" }).selectOption("AR");
  await d.getByRole("region", { name: "De tus series" }).getByText("Severance").waitFor();
  await page.waitForTimeout(1500);
  lento = 0;
  const g = await page.evaluate(() => ({ news: JSON.parse(localStorage.getItem("butaca:news:v2"))?.country, air: Object.values(JSON.parse(localStorage.getItem("butaca:airing:v1")) || {}).map((e) => `${e.c}:${e.on}`) }));
  await pelis(page, d);
  const c = await texto(d, "En cines");
  ok(`4 bis. si cambias de país mientras carga, se queda lo del nuevo (${g.news}, ${g.air.join(" ")})`, g.news === "AR" && g.air.every((x) => x === "AR:Netflix" || x === "AR:Flow") && c.includes("Porteña") && !c.includes("SoloEspaña"));
  ok("   sin errores", errors.length === 0);
  await ctx.close();
}

// ─── 5. cerrar la pregunta sin contestar ───
{
  const { ctx, page } = await open("America/Bogota", { before: {} });
  const ask = page.getByRole("dialog", { name: "Tu país" });
  await ask.waitFor();
  await page.evaluate(() => history.back());
  await page.waitForTimeout(400);
  await page.reload();
  await page.getByText("¿Qué toca hoy?").waitFor();
  await page.waitForTimeout(400);
  ok("5. si la cierras, no insiste: se queda el probable", (await ask.count()) === 0);
  const d = await novedades(page);
  ok("   y Novedades lo recuerda, con su «Está bien»", (await d.getByRole("note").innerText()).includes("Hemos puesto Colombia"));
  await d.getByRole("button", { name: "Está bien" }).click();
  ok("   que lo quita", (await d.getByRole("note").count()) === 0);
  await ctx.close();
}

// ─── 6. quien instala la app: se elige en la bienvenida ───
for (const [zona, w, h, elegir, sale] of [["America/Montevideo", 360, 640, null, "UY"], ["America/La_Paz", 390, 844, "SV", "SV"], ["Europe/Madrid", 390, 844, null, "ES"]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, timezoneId: zona, locale: "es-419" });
  await ctx.route(/themoviedb|tmdb\.org|tvmaze|itunes/, (r) => r.abort());
  const page = await ctx.newPage();
  await page.goto(PAGE);
  const g = page.getByRole("group", { name: "Tu país" });
  await g.waitFor();
  const antes = await g.locator('[aria-pressed="true"]').innerText();
  if (elegir) await g.getByRole("combobox", { name: "Otro país" }).selectOption(elegir);
  await page.screenshot({ path: `shot40-bienvenida-${sale}.png` });
  const entra = page.getByRole("button", { name: /Entrar a la sala/ });
  const caja = await entra.boundingBox();
  await entra.click();
  await page.waitForTimeout(300);
  const g2 = await page.evaluate(() => JSON.parse(localStorage.getItem("butaca:country:v1")));
  ok(`6. al instalarla en ${zona} viene marcado «${antes.replace(/[^\p{L} ]/gu, "").trim()}»${elegir ? ", eliges otro de la lista" : ""} y se guarda: ${g2.code}`, g2.code === sale && g2.auto === false);
  if (h === 640) ok("   en un móvil pequeño, «Entrar a la sala» se ve sin bajar", caja.y + caja.height <= h);
  await ctx.close();
}
await browser.close();
console.log(fallos ? `\n${fallos} fallo(s)` : "\nTodo en orden");
process.exit(fallos ? 1 : 0);
