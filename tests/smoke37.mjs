// Tablet (25 dic 2026): en la TCL de 11" del usuario la app se quedaba con ancho de móvil,
// en una columna en el centro. Tamaños: el suyo de pie y tumbado, y dos móviles.
import { PAGE } from "./server.mjs";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
let fallos = 0;
const poster = { from: "#3b4863", to: "#0b0e16", emoji: "🎬" };
const HOY = new Date("2026-12-25T16:37:00");
const LIB = [
  ...Array.from({ length: 6 }, (_, i) => ({ id: 1 + i, type: "series", tmdbId: 1 + i, title: `Serie en curso ${i}`, year: 2020, genre: "Drama", status: "watching", seasons: [{ eps: 10, watched: 3 }], addedAt: 50 - i, poster })),
  ...Array.from({ length: 9 }, (_, i) => ({ id: 20 + i, type: "movie", tmdbId: 20 + i, title: `Pendiente con un título más bien largo ${i}`, year: 2020, genre: "Drama · Comedia", runtime: 100, status: "watchlist", addedAt: 40 - i, poster })),
  ...Array.from({ length: 20 }, (_, i) => ({ id: 40 + i, type: "movie", tmdbId: 40 + i, title: `Vista ${i}`, year: 2020, genre: "Drama", runtime: 100, status: "watched", rating: 1 + (i % 5), watchedAt: HOY.getTime() - i * 864e5, dated: true, addedAt: 30 - i, poster })),
];
const NEWS = { series: Array.from({ length: 4 }, (_, i) => ({ item: { type: "series", title: `Estreno ${i}`, tmdbId: 900 + i, year: 2027, poster }, date: "2026-12-27", season: 1, episode: 1, kind: "series", provider: "Lionsgate+ en Prime" })), movies: { cinema: [], streaming: [], soon: [] } };

async function probar(nombre, w, h, esperado) {
  const out = [];
  const ok = (label, cond) => { if (!cond) fallos++; out.push(`${cond ? "✓" : "✗ FALLO"} ${label}`); };
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true });
  await ctx.route(/api\.themoviedb\.org/, (r) => r.fulfill({ json: { results: /trending/.test(r.request().url()) ? [{ id: 777, media_type: "movie", title: "Carta", release_date: "2020-01-01", overview: "Texto de la carta. ".repeat(12), vote_average: 7 }] : [], seasons: [], reviews: { results: [] } } }));
  await ctx.route(/(tvmaze|itunes\.apple|image\.tmdb)/, (r) => r.abort());
  const page = await ctx.newPage();
  await page.clock.setFixedTime(HOY);
  await page.goto(PAGE);
  await page.getByRole("button", { name: /Entrar a la sala/ }).waitFor();
  await page.waitForTimeout(200);
  await page.evaluate(([lib, news, ts]) => {
    for (const [k, v] of [["welcome:v1", "1"], ["tour:v1", "1"], ["tmdb-key", "k"], ["recap:v1", '{"2026":{"seen":true}}'], ["lib:v1", JSON.stringify(lib)], ["news:v2", JSON.stringify({ ts, day: "2026-12-25", data: news })]]) localStorage.setItem(`butaca:${k}`, v);
  }, [LIB, NEWS, HOY.getTime()]);
  await page.reload();
  await page.waitForTimeout(600);
  const nav = async (n) => { await page.getByRole("button", { name: n, exact: true }).click(); await page.waitForTimeout(250); };
  // nada se sale por los lados (lo que va en un carrusel no cuenta)
  const cabe = () => page.evaluate(() => {
    const W = innerWidth;
    if (document.documentElement.scrollWidth > W) return "la página se desplaza a lo ancho";
    for (const e of document.querySelectorAll("button, p, h1, h2, h3, input")) {
      const b = e.getBoundingClientRect();
      if (!b.width || b.bottom < 0 || b.top > innerHeight || e.closest(".overflow-x-auto")) continue;
      if (b.left < -1 || b.right > W + 1) return `«${e.innerText.slice(0, 30)}» (${Math.round(b.left)}–${Math.round(b.right)})`;
    }
    return "";
  });
  const columnas = (sel) => page.evaluate((s) => { const y = {}; for (const e of document.querySelectorAll(s)) { const b = e.getBoundingClientRect(); if (b.width) y[Math.round(b.top)] = (y[Math.round(b.top)] || 0) + 1; } return Math.max(0, ...Object.values(y)); }, sel);
  const ancho = await page.locator("main").evaluate((e) => e.getBoundingClientRect().width);

  ok(`${nombre} (${w}×${h}): ocupa ${Math.round((100 * ancho) / w)} % del ancho`, ancho >= Math.min(w, esperado.ancho));
  ok("   Hoy cabe", !(await cabe()));
  const noche = await page.getByRole("button", { name: /^Empezar / }).evaluateAll((l) => l.filter((e) => e.offsetParent).length);
  ok(`   «Para esta noche» enseña ${noche}`, noche === (esperado.tablet ? 6 : 4));
  await nav("Pelis");
  await page.getByRole("button", { name: /^Vistas/ }).first().click();
  await page.waitForTimeout(250);
  const c = await columnas("main .group");
  ok(`   Pelis en ${c} columnas, y cabe`, c === esperado.columnas && !(await cabe()));
  await page.getByText("Vista 3", { exact: true }).click();
  await page.waitForTimeout(450);
  const f = await page.locator("[role=dialog] > div").first().boundingBox();
  const centrada = Math.abs(f.x + f.width / 2 - w / 2) < 2;
  ok(`   la ficha ${esperado.tablet ? "es una ventana centrada" : "sube desde abajo"}`, centrada && (esperado.tablet ? f.y > 20 && f.y + f.height < h - 20 && f.width > 600 : Math.abs(f.y + f.height - h) < 2) && !(await cabe()));
  await page.getByRole("button", { name: "Cerrar ficha" }).click();
  await page.waitForTimeout(150);
  await nav("Stats");
  ok("   Stats cabe", !(await cabe()));
  await page.evaluate(() => window.scrollTo(0, 99999));
  await page.waitForTimeout(150);
  ok("   y su final también", !(await cabe()));
  await page.evaluate(() => window.scrollTo(0, 0));
  await nav("Hoy");
  await page.getByRole("button", { name: "Abrir Novedades" }).click();
  await page.waitForTimeout(500);
  const filas = await columnas("[role=dialog] section[aria-label='Estrenos de esta semana'] > div:last-child > div");
  ok(`   Novedades a ${filas}, y cabe`, filas === (esperado.tablet ? 2 : 1) && !(await cabe()));
  await page.getByRole("button", { name: "Cerrar Novedades" }).click();
  await page.waitForTimeout(150);
  await page.getByText("🔥 Descubrir").click();
  await page.waitForTimeout(900);
  const carta = await page.locator("[role=dialog] .touch-none").first().boundingBox();
  const boton = await page.getByRole("button", { name: "Marcar como vista" }).boundingBox();
  ok(`   la carta de Descubrir mide ${Math.round(carta.width)}×${Math.round(carta.height)} y los botones se ven`, carta.width <= 600 + (esperado.tablet ? 0 : w) && boton.y + boton.height <= h && !(await cabe()));
  await ctx.close();
  return out.join("\n");
}

for (const p of [
  probar("tablet de pie", 753, 1180, { tablet: true, ancho: 753, columnas: 5 }),
  probar("tablet tumbada", 1205, 753, { tablet: true, ancho: 1000, columnas: 7 }),
  probar("móvil", 360, 800, { ancho: 360, columnas: 3 }),
  probar("móvil tumbado", 800, 360, { ancho: 448, columnas: 3 }),
]) console.log(await p);
await browser.close();
console.log(fallos ? `\n${fallos} fallo(s)` : "\ntodo en verde");
process.exit(fallos ? 1 : 0);
