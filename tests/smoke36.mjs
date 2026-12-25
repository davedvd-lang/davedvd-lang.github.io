// Una videoteca enorme (25 dic 2026): una real tenía unos 6.000 títulos, 5.000 de ellos
// «No me interesa», y llenaba el 77 % del almacén. Al llenarse, la app habría dejado de
// guardar sin decirlo. Datos inventados con las mismas proporciones.
import { PAGE } from "./server.mjs";
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";

const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
let fallos = 0;
const parte = async (fn) => {
  const out = [];
  try { await fn((label, cond) => { if (!cond) fallos++; out.push(`${cond ? "✓" : "✗ FALLO"} ${label}`); }); }
  catch (e) { fallos++; out.push(`✗ FALLO se paró: ${e.stack}`); }
  return out.join("\n");
};
const sinopsis = "Una historia inventada para esta prueba, de un largo parecido al de verdad. ".repeat(4);
const crear = (skipped) => [
  ...Array.from({ length: 130 }, (_, i) => ({ id: i + 1, tmdbId: i + 1, type: "movie", title: `Vista ${i}`, year: 2000, genre: "Drama", synopsis: sinopsis, status: "watched", rating: 4, past: true, addedAt: 9e11 - i, poster: { from: "#3b4863", to: "#0b0e16", emoji: "🎬" } })),
  { id: 999, type: "movie", title: "Con su color", year: 1999, genre: "Terror", synopsis: "A mano", status: "skipped", addedAt: 5, note: "Mi nota", poster: { from: "#9f1239", to: "#18181b", emoji: "⚔️" } },
  ...Array.from({ length: skipped }, (_, i) => ({ id: 1000 + i, tmdbId: 1000 + i, type: "movie", title: `Descartada ${i}`, year: 2010, genre: "Terror · Suspense", synopsis: sinopsis, released: "2010-05-05", tmdbRating: 6.1, runtime: 95, img: `https://image.tmdb.org/t/p/w342/abcdefghijklmnopqrstuvwxy${i}.jpg`, status: "skipped", addedAt: 8e11 - i, poster: { from: "#3b4863", to: "#0b0e16", emoji: "🎬" } })),
];
async function abrir(lib) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, acceptDownloads: true });
  await ctx.route(/api\.themoviedb\.org/, (r) => r.fulfill({ json: { results: [], reviews: { results: [] }, overview: "La sinopsis, otra vez" } }));
  await ctx.route(/(tvmaze|itunes\.apple|image\.tmdb)/, (r) => r.abort());
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(PAGE);
  await page.getByRole("button", { name: /Entrar a la sala/ }).waitFor();
  await page.waitForTimeout(200);
  await page.evaluate((lib) => {
    for (const [k, v] of [["welcome:v1", "1"], ["tour:v1", "1"], ["tmdb-key", "k"], ["lib:v1", JSON.stringify(lib)]]) localStorage.setItem(`butaca:${k}`, v);
  }, lib);
  await page.reload();
  await page.getByText("¿Qué toca hoy?").waitFor();
  await page.waitForTimeout(700);
  return { ctx, page };
}
const guardada = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("butaca:lib:v1")));
const nav = async (page, n) => { await page.getByRole("button", { name: n, exact: true }).click(); await page.waitForTimeout(250); };
const pintadas = (page) => page.locator("main .group").count();
const aviso = (page) => page.getByRole("alert").innerText({ timeout: 500 }).catch(() => "");

const ligera = parte(async (ok) => {
  const LIB = crear(3000);
  const { ctx, page } = await abrir(LIB);
  const antes = JSON.stringify(LIB).length;
  const g = await guardada(page);
  const pct = Math.round((100 * JSON.stringify(g).length) / antes);
  ok(`1. se guarda más ligera (${pct} % de lo que ocupaba), con todos los títulos`, pct < 60 && g.length === LIB.length);
  const d = g.find((i) => i.id === 1000);
  ok("   de lo que no te interesa se quita lo que se puede volver a pedir, y nada más", !("synopsis" in d) && !("poster" in d) && d.title === "Descartada 0" && d.img && d.released && d.tmdbRating === 6.1);
  ok("   lo demás conserva su sinopsis", g.find((i) => i.id === 1).synopsis === sinopsis);
  const m = g.find((i) => i.id === 999);
  ok("   y lo que no viene de TMDB, todo (no se podría recuperar)", m.synopsis === "A mano" && m.note === "Mi nota" && m.poster.emoji === "⚔️");
  ok("   sin avisos: hay sitio", (await aviso(page)) === "");

  await nav(page, "Pelis");
  await page.getByRole("button", { name: /^No me interesa/ }).first().click();
  await page.waitForTimeout(300);
  const n0 = await pintadas(page);
  ok(`2. una lista de 3.001 no se pinta de golpe (${n0})`, n0 >= 60 && n0 <= 180);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(500);
  ok(`   al bajar van saliendo más (${await pintadas(page)})`, (await pintadas(page)) > n0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole("button", { name: /^Vistas/ }).first().click();
  await page.waitForTimeout(300);
  ok("   el contador dice el total, no lo pintado", /130/.test(await page.getByRole("button", { name: /^Vistas/ }).first().innerText()));
  for (let i = 0; i < 6; i++) { await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(150); }
  ok("   y se llega hasta el final (130)", (await pintadas(page)) === 130 && (await page.getByTestId("more").count()) === 0);

  // al reabrir ya no la tiene (en la primera sesión aún está en memoria): la pide
  await page.reload();
  await page.getByText("¿Qué toca hoy?").waitFor();
  await page.waitForTimeout(400);
  await nav(page, "Pelis");
  await page.getByRole("button", { name: /^No me interesa/ }).first().click();
  await page.waitForTimeout(250);
  await page.getByText("Descartada 0", { exact: true }).click();
  await page.getByText("La sinopsis, otra vez").waitFor({ timeout: 8000 }).catch(() => {});
  ok("3. su ficha sigue teniendo sinopsis", (await page.getByText("La sinopsis, otra vez").count()) === 1);
  await page.getByRole("dialog").getByRole("button", { name: "Por ver", exact: true }).click();
  await page.waitForTimeout(400);
  ok("   y si vuelve a interesarte, se guarda con ella", (await guardada(page)).find((i) => i.id === 1000).synopsis === "La sinopsis, otra vez");
  await page.getByRole("button", { name: "Cerrar ficha" }).click();

  await nav(page, "Stats");
  const [baja] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Exportar/ }).click()]);
  const copia = JSON.parse(readFileSync(await baja.path(), "utf8"));
  page.on("dialog", (x) => x.accept());
  await page.getByLabel("Importar copia de seguridad").setInputFiles({ name: "c.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(copia)) });
  await page.waitForTimeout(700);
  const v = await guardada(page);
  ok("4. exportar e importar: vuelven todos, y se ven", copia.library.length === LIB.length && v.length === LIB.length && page.errors.length === 0);
  if (page.errors.length) console.log(page.errors);
  await ctx.close();
});

const llena = parte(async (ok) => {
  const { ctx, page } = await abrir(crear(50));
  await page.evaluate(() => { let n = 5.4e6; while (n > 50) { try { localStorage.setItem("relleno", (localStorage.getItem("relleno") || "") + "a".repeat(n)); } catch { n = Math.floor(n / 2); } } });
  await nav(page, "Pelis");
  await page.getByRole("button", { name: /^Vistas/ }).first().click();
  await page.waitForTimeout(200);
  const puntuar = async (n) => {
    await page.getByText("Vista 3", { exact: true }).click();
    await page.waitForTimeout(250);
    await page.getByRole("dialog").locator("textarea").fill(`nota larga ${"z".repeat(3000 * n)}`);
    await page.waitForTimeout(300);
    await page.getByRole("button", { name: "Cerrar ficha" }).click();
    await page.waitForTimeout(250);
  };
  await puntuar(1);
  ok("5. si no cabe, lo dice (antes callaba)", /No queda sitio: lo último no se está guardando/.test(await aviso(page)));
  const [baja] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Guardar una copia" }).click()]);
  ok("   y la copia que ofrece lleva también lo que no cupo", /nota larga/.test(readFileSync(await baja.path(), "utf8")));
  await page.evaluate(() => localStorage.removeItem("relleno"));
  await puntuar(2);
  ok("   en cuanto hay hueco, guarda y se quita el aviso", (await aviso(page)) === "" && /nota larga/.test((await guardada(page)).find((i) => i.id === 4).note));
  await ctx.close();
});

const casi = parte(async (ok) => {
  const { ctx, page } = await abrir(crear(0).map((i) => ({ ...i, note: "n".repeat(35e3) })));
  ok("6. cerca del tope avisa ANTES de llenarse", /le queda poco sitio/.test(await aviso(page)));
  await ctx.close();
});

for (const p of [ligera, llena, casi]) console.log(await p);
await browser.close();
console.log(fallos ? `\n${fallos} fallo(s)` : "\ntodo en verde");
process.exit(fallos ? 1 : 0);
