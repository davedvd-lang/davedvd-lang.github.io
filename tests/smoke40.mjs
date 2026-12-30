// Tu país (31 dic 2026): 7 de cada 10 instalaciones son de fuera de España, y la app solo
// enseñaba estrenos y plataformas de aquí. El usuario: «que cada país pueda ver sus
// estrenos… para hacerla ya mismo». Hoy = jue 17 dic 2026.
import { PAGE } from "./server.mjs";
import { chromium } from "playwright-core";
import { guessCountry } from "../src/country.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
let fallos = 0;
const ok = (label, cond) => { if (!cond) fallos++; console.log(`${cond ? "✓" : "✗ FALLO"} ${label}`); };

// ─── 0. de la zona horaria al país ───
const casos = [["America/Argentina/Buenos_Aires", "es-AR", "AR"], ["America/Santiago", "es-419", "CL"], ["America/Bogota", "es-US", "CO"], ["America/Mexico_City", "es-MX", "MX"],
  ["America/Lima", "es", "PE"], ["America/Santo_Domingo", "es", "DO"], ["America/El_Salvador", "es", "SV"], ["America/Montevideo", "es", "UY"], ["America/Caracas", "es", "VE"],
  ["America/New_York", "es-US", "US"], ["America/Puerto_Rico", "es", "US"], ["Europe/Madrid", "es-ES", "ES"], ["Atlantic/Canary", "es-ES", "ES"],
  ["Europe/Paris", "es-ES", "ES"], ["UTC", "en-US", "ES"], ["", "es-PE", "PE"], [undefined, undefined, "ES"]];
const mal = casos.filter(([z, l, c]) => guessCountry(z, l) !== c);
ok(`0. el país sale de la zona horaria (${casos.length} casos); de viaje en París o sin saberlo, España${mal.length ? ` — mal: ${JSON.stringify(mal)}` : ""}`, !mal.length);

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
const CINES = { ES: [peli(1, "En Todas"), peli(5, "Solo España")], AR: [peli(1, "En Todas"), peli(2, "Porteña"), peli(3, "Rosarina")], UY: [] };
const SEV = { status: "Returning Series", next_episode_to_air: { season_number: 2, episode_number: 4, air_date: "2026-12-18" }, seasons: [{ season_number: 2, air_date: "2025-01-01" }], ...flat({ ES: "Apple TV+", AR: "Flow", UY: "HBO Max" }) };
const poster = { from: "#3b4863", to: "#0b0e16", emoji: "📺" };
const LIB = [{ id: 1, type: "series", title: "Severance", year: 2022, tmdbId: 95396, status: "watching", genre: "Drama", synopsis: "Oficina.", seasons: [{ eps: 9, watched: 2 }], addedAt: 1, poster }];

async function open(timezoneId, { before } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, timezoneId, locale: "es-419" });
  const pedido = [];
  await ctx.route(/api\.themoviedb\.org/, (r) => {
    const u = new URL(r.request().url());
    const q = u.searchParams;
    const [, kind, id] = /\/3\/(tv|movie)\/(\d+)$/.exec(u.pathname) || [];
    if (kind === "tv") return r.fulfill({ json: SEV });
    if (kind === "movie") return r.fulfill({ json: { runtime: 100, genres: [{ name: "Drama" }], ...MOVIE[id] } });
    if (/discover/.test(u.pathname)) pedido.push(Object.fromEntries(q));
    let results = [];
    if (/discover\/movie/.test(u.pathname)) {
      const region = q.get("region");
      if (q.get("with_release_type") === "4") results = region ? [] : [peli(6, "Digital Aquí"), peli(7, "Digital Solo España")];
      else if (!region) results = [peli(8, "Del Mundo", "2026-12-18"), peli(1, "En Todas", "2026-12-12")];
      else if (q.get("release_date.gte") > "2026-12-17") results = region === "AR" ? [peli(4, "Nochevieja")] : [];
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
  const d = await novedades(page);
  const pide = d.getByRole("combobox", { name: "Tu país" });
  ok("1. con la hora de Buenos Aires, sale Argentina sin tocar nada", (await pide.inputValue()) === "AR");
  ok("   y lo dice, por si no es", (await d.getByRole("note").innerText()).includes("Hemos puesto Argentina"));
  ok("   Severance: en Flow, no en la plataforma española que había guardada", (await texto(d, "De tus series")).includes("SeveranceT2·E4Flow"));
  await d.getByRole("button", { name: "Está bien" }).click();
  ok("   «Está bien» quita el aviso", (await d.getByRole("note").count()) === 0);
  await pelis(page, d);
  const cines = await texto(d, "En cines");
  ok("   En cines: los de Argentina, con su fecha (Hoy, no el 12 de España)", cines.includes("estrenosenArgentina") && cines.includes("EnTodasCinesHoy") && cines.includes("Porteña") && !cines.includes("SoloEspaña"));
  ok("   Próximamente: el del 31 en Argentina", (await texto(d, "Próximamente en cines")).includes("Nochevieja"));
  const plat = await texto(d, "Nuevas en plataformas");
  ok("   En plataformas: lo que ya se ve en Argentina, sin inventar la fecha", plat.includes("DigitalAquíStreamingFlow") && !plat.includes("DigitalSoloEspaña"));
  ok("   con estrenos de sobra, nada de «internacionales»", (await d.getByRole("region", { name: "Estrenos internacionales" }).count()) === 0);
  ok("   a TMDB no se le pide nada de España", pedido.length > 0 && pedido.every((q) => q.region !== "ES" && q.watch_region !== "ES"));
  await page.screenshot({ path: "shot40-argentina.png" });

  // la ficha
  await page.evaluate(() => history.back());
  await page.waitForTimeout(450);
  await page.getByText("Severance").first().click();
  const ficha = page.getByRole("dialog").last();
  await ficha.getByText("En streaming:").waitFor();
  ok("   su ficha: en streaming, Flow", (await ficha.getByText("Flow", { exact: true }).count()) === 1 && (await ficha.getByText("Movistar Plus+").count()) === 0);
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
  ok("4. con la hora de Madrid: España y sin aviso", (await d.getByRole("combobox", { name: "Tu país" }).inputValue()) === "ES" && (await d.getByRole("note").count()) === 0);
  await pelis(page, d);
  ok("   ni busca ni enseña nada de fuera", (await d.getByRole("region", { name: "Estrenos internacionales" }).count()) === 0 && pedido.filter((q) => q.with_release_type).every((q) => q.region === "ES"));
  ok("   sin errores", errors.length === 0);
  await ctx.close();
}
await browser.close();
console.log(fallos ? `\n${fallos} fallo(s)` : "\nTodo en orden");
process.exit(fallos ? 1 : 0);
