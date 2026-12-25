// Los fallos que se veían en las capturas reales del usuario (24 dic 2026, 360 px):
// «undefined min», «1 temporadas», títulos en coreano y géneros en inglés ya guardados,
// el carrusel cortado por la izquierda, la hora encima de las carátulas y, en Novedades,
// el día suelto en otra línea («· 1 ene»).
import { PAGE } from "./server.mjs";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
let fallos = 0;
const ok = (label, cond) => { if (!cond) fallos++; console.log(`${cond ? "✓" : "✗ FALLO"} ${label}`); };
const poster = { from: "#3b4863", to: "#0b0e16", emoji: "🎬" };
const HOY = new Date("2026-12-24T15:13:00");
const peli = (o) => ({ type: "movie", status: "watchlist", genre: "Terror", year: 2026, addedAt: 1, poster, ...o });
const serie = (o) => ({ type: "series", status: "watchlist", genre: "Drama", year: 2026, seasons: [{ eps: 8, watched: 0 }], addedAt: 1, poster, ...o });
const LIB = [
  peli({ id: 1, title: "Un lugar tranquilo 3", released: "2027-07-09", tmdbId: 11 }),
  serie({ id: 2, title: "각성", tmdbId: 12, year: 2027, released: "2027-01-15", genre: "Sci-Fi & Fantasy · Misterio" }),
  peli({ id: 3, title: "Todo menos fantasmas", released: "2026-10-01", tmdbId: 13 }),
  serie({ id: 4, title: "Nuestro mundo de maravillas", released: "2026-11-01", tmdbId: 14, genre: "Action & Adventure" }),
  serie({ id: 5, title: "Efectos secundarios", released: "2025-02-02", tmdbId: 15, seasons: [{ eps: 10, watched: 0 }, { eps: 10, watched: 0 }] }),
  serie({ id: 6, title: "Lucky Luke", status: "watching", tmdbId: 16, seasons: [{ eps: 8, watched: 3 }] }),
  serie({ id: 7, title: "Supacell", status: "watching", tmdbId: 17, seasons: [{ eps: 6, watched: 6 }, { eps: 6, watched: 0 }] }),
  serie({ id: 8, title: "Tatort", status: "skipped", tmdbId: 18, year: 1970 }),
  serie({ id: 9, title: "Cuando habla el corazón", status: "skipped", tmdbId: 19, year: 2014 }),
  serie({ id: 10, title: "国民クイズ", tmdbId: 20, status: "paused" }), // TMDB no tiene otro título
  ...Array.from({ length: 60 }, (_, i) => serie({ id: 200 + i, title: `버린 ${i}`, tmdbId: 200 + i, status: "skipped" })),
  serie({ id: 12, title: "취사병 전설이 되다", tmdbId: 22, status: "watching", seasons: [{ eps: 12, watched: 0 }] }), // sin ficha en inglés
  peli({ id: 13, title: "国宝", tmdbId: 23 }), // solo tiene la transcripción y un alternativo
  peli({ id: 11, title: "Cine en casa", status: "watching", tmdbId: 21 }),
  ...Array.from({ length: 9 }, (_, i) => peli({ id: 30 + i, title: `Vista ${i}`, status: "watched", rating: 4, watchedAt: HOY.getTime() - i * 864e5, dated: true, runtime: 100 })),
];
const EN = { 12: "Awakening", 20: "国民クイズ" };
const OTROS = {
  22: { translations: { translations: [{ iso_639_1: "ko", data: { name: "취사병 전설이 되다" } }, { iso_639_1: "en", data: { name: "" } }, { iso_639_1: "es", data: { name: "La leyenda del cocinero" } }] } },
  23: { alternative_titles: { titles: [{ iso_3166_1: "JP", title: "Kokuhou", type: "Romanization" }, { iso_3166_1: "US", title: "Kokuho", type: "" }] } },
};
const pedidos = [];
const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1, hasTouch: true });
await ctx.route(/api\.themoviedb\.org/, (r) => {
  const u = new URL(r.request().url());
  const id = /\/3\/(?:tv|movie)\/(\d+)$/.exec(u.pathname)?.[1];
  if (id && u.searchParams.get("language") === "en-US") { if (!/credits/.test(u.search)) pedidos.push(id); /* con credits, es la ficha */ return r.fulfill({ json: { name: EN[id] ?? "제목", ...OTROS[id] } }); }
  return r.fulfill({ json: id ? { seasons: [] } : { results: [] } });
});
await ctx.route(/(tvmaze|itunes\.apple|image\.tmdb)/, (r) => r.abort());
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.clock.setFixedTime(HOY);
await page.goto(PAGE);
await page.getByRole("button", { name: /Entrar a la sala/ }).waitFor();
await page.waitForTimeout(200);
await page.evaluate(([lib, ts]) => {
  const item = (id) => { const i = lib.find((x) => x.id === id); return { type: i.type, title: i.title, year: i.year, tmdbId: i.tmdbId, poster: i.poster }; };
  const data = {
    series: [
      { item: item(8), date: "2027-01-01", season: 58, episode: 1, kind: "season", provider: "Prime Video" },
      { item: item(9), date: "2027-01-03", season: 14, episode: 1, kind: "season", provider: "Lionsgate+ en Prime" },
    ],
    movies: { cinema: [], streaming: [], soon: [] },
  };
  localStorage.setItem("butaca:lib:v1", JSON.stringify(lib));
  localStorage.setItem("butaca:tmdb-key", "k");
  localStorage.setItem("butaca:welcome:v1", "1");
  localStorage.setItem("butaca:news:v2", JSON.stringify({ ts, day: "2026-12-24", data }));
}, [LIB, HOY.getTime()]);
await page.reload();
await page.waitForTimeout(900);

const texto = () => page.locator("main").innerText();
const lib = () => page.evaluate(() => JSON.parse(localStorage.getItem("butaca:lib:v1")));
const nav = async (n) => { await page.getByRole("button", { name: n, exact: true }).click(); await page.waitForTimeout(250); };

// ─── Hoy ───
let t = await texto();
ok("1. ni rastro de «undefined»", !/undefined|NaN/.test(t));
ok("   «1 temporada» y «2 temporadas»", /1 temporada ·/.test(t) && /2 temporadas ·/.test(t) && !/1 temporadas/.test(t));
const noche = t.slice(t.indexOf("Para esta noche"), t.indexOf("Últimas vistas"));
ok("2. «Para esta noche» solo trae lo que ya se puede ver", /Todo menos fantasmas/.test(noche) && !/lugar tranquilo|Awakening/i.test(noche));
for (let i = 0; i < 12; i++) {
  await page.getByRole("button", { name: /Sorpréndeme/ }).click();
  await page.waitForTimeout(60);
  if (/lugar tranquilo|Awakening/i.test(await page.getByRole("dialog").last().innerText())) { ok("   «Sorpréndeme» propuso algo sin estrenar", false); }
  await page.goBack();
  await page.waitForTimeout(60);
}
const carta = await page.locator("main .snap-start").first().boundingBox();
ok(`3. la primera de «Sigues viendo» respeta el margen (x=${Math.round(carta.x)})`, Math.round(carta.x) === 20);

// ─── lo ya guardado se arregla solo ───
const l = await lib();
ok("4. «각성» pasa a «Awakening»", l.find((i) => i.id === 2).title === "Awakening");
ok("   sin ficha en inglés, vale otra traducción; o un título alternativo", l.find((i) => i.id === 12).title === "La leyenda del cocinero" && l.find((i) => i.id === 13).title === "Kokuho");
ok("   con cola larga, primero los que ves y no los descartados", pedidos.length === 40 && pedidos.slice(0, 4).every((id) => +id < 200));
ok("   si no hay otro título, se queda como está", l.find((i) => i.id === 10).title === "国民クイズ");
ok("   géneros en español", l.find((i) => i.id === 2).genre === "Ciencia ficción y fantasía · Misterio" && l.find((i) => i.id === 4).genre === "Acción y aventura");
const n = pedidos.length;
await page.reload();
await page.waitForTimeout(700);
const repes = pedidos.slice(n).filter((id) => pedidos.slice(0, n).includes(id));
ok("   al reabrir sigue con los que faltan, sin repetir", pedidos.length > n && repes.length === 0);

// ─── todo por estrenar: se enseña, con su fecha ───
await nav("Series");
await nav("Pelis");
t = await texto();
await page.getByRole("button", { name: /Duración/ }).click();
await page.waitForTimeout(200);
ok("5. ordenar por duración, sin «undefined»", !/undefined/.test(await texto()));

// ─── la franja de la hora ───
await page.addStyleTag({ content: "[data-testid=status-strip]{height:32px!important}" }); // la zona segura del móvil
await nav("Hoy");
await page.evaluate(() => window.scrollTo(0, 300));
await page.waitForTimeout(200);
const franja = await page.getByTestId("status-strip").evaluate((el) => {
  const b = el.getBoundingClientRect(); const c = getComputedStyle(el);
  return { y: b.y, w: b.width, bg: c.backgroundColor, pos: c.position };
});
ok("6. al bajar, la hora queda sobre fondo liso", franja.y === 0 && franja.w === 360 && franja.pos === "fixed" && !/rgba\(.*, 0(\.\d+)?\)/.test(franja.bg));
await page.evaluate(() => window.scrollTo(0, 0));

// ─── Novedades: el día no se queda solo en otra línea ───
await page.getByRole("button", { name: "Abrir Novedades" }).click();
await page.waitForTimeout(500);
for (const [titulo, plat] of [["Tatort", "Prime Video"], ["Cuando habla el corazón", "Lionsgate+ en Prime"]]) {
  const fila = page.getByRole("dialog").getByRole("button", { name: new RegExp(titulo) });
  const a = await fila.getByText(plat, { exact: true }).boundingBox();
  const b = await fila.getByText(/· \d+ ene/).boundingBox();
  const f = await fila.boundingBox();
  ok(`7. ${titulo}: «${plat}» y el día, en la misma línea y dentro`, Math.abs(a.y - b.y) < 2 && b.x > a.x && b.x + b.width <= f.x + f.width);
}
await page.screenshot({ path: "shot34-novedades.png" });
ok("   sin errores de JS", errors.length === 0);
if (errors.length) console.log(errors);

// ─── vistas sin nota, de antes: se puntúan seguidas desde «Vistas» ───
await page.evaluate((lib) => localStorage.setItem("butaca:lib:v1", JSON.stringify(lib.map((i) => (/^Vista [0-4]$/.test(i.title) ? { ...i, rating: undefined } : i)))), LIB);
await page.reload();
await page.waitForTimeout(500);
const activa = () => page.locator("main button.bg-brass").first().innerText();
const abreEn = async (lib) => { // Pelis, recién abierta la app
  await page.evaluate((l) => localStorage.setItem("butaca:lib:v1", JSON.stringify(l)), lib);
  await page.reload();
  await page.waitForTimeout(450);
  await nav("Pelis");
  return (await activa()).replace(/\s+/g, " ");
};
const ahora = await lib();
ok("7b. Pelis abre en «Por ver», no en «Viendo» (vacía casi siempre)", /^Por ver/.test(await abreEn(ahora)));
ok("   si no tienes pendientes, en «Vistas»", /^Vistas/.test(await abreEn(ahora.filter((i) => i.type !== "movie" || i.status === "watched"))));
await page.getByRole("button", { name: /^Abandonadas/ }).click();
await nav("Hoy");
await nav("Pelis");
ok("   y luego recuerda la que estabas mirando", /^Abandonadas/.test(await activa()));
await abreEn(ahora);
ok("8. en «Por ver» no se habla de notas", (await page.getByText(/sin nota/).count()) === 0);
await page.getByRole("button", { name: /^Vistas/ }).click();
await page.waitForTimeout(200);
await page.getByRole("button", { name: /5 sin nota/ }).click();
await page.waitForTimeout(250);
const nota = page.getByRole("dialog", { name: "Poner nota" });
ok("   «5 sin nota» abre solo esas", (await nota.getByRole("group").count()) === 5);
await nota.getByRole("button", { name: "Vista 0: 4 estrellas" }).click();
await nota.getByRole("button", { name: "Vista 1: 1 estrella", exact: true }).click();
ok("   al puntuarlas no se van de la lista", (await nota.getByRole("group").count()) === 5);
await page.goBack();
await page.waitForTimeout(300);
ok("   «atrás» la cierra y lo puntuado queda guardado", (await nota.count()) === 0 && (await lib()).find((i) => i.title === "Vista 0").rating === 4 && (await page.getByRole("button", { name: /3 sin nota/ }).count()) === 1);

// ─── una videoteca con todo por estrenar ───
await page.evaluate((x) => localStorage.setItem("butaca:lib:v1", JSON.stringify([x])), LIB[0]);
await page.reload();
await page.waitForTimeout(500);
ok("9. si todo está por estrenar, lo enseña con su fecha", /sale el 9 jul 2027 · Terror/.test(await texto()));

await browser.close();
console.log(fallos ? `\n${fallos} fallo(s)` : "\ntodo en verde");
process.exit(fallos ? 1 : 0);
