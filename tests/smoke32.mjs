import { PAGE } from "./server.mjs";
// «Tu año en Butaca»: resumen anual en historias, con imagen para compartir.
// Regla: solo cuenta lo visto ESE año (nada «de antes»). Hoy = mié 23 dic 2026.
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { buildRecap, recapSeason, recapYear } from "../src/recap.js";

let fallos = 0;
const ok = (label, cond) => { if (!cond) fallos++; console.log(`${cond ? "✓" : "✗ FALLO"} ${label}`); };
const t = (s) => new Date(s).getTime();
const poster = { from: "#7c2d12", to: "#0b0e16", emoji: "🎬" };
let id = 0;
const it = (type, title, seen, o = {}) => ({ id: ++id, type, title, year: 2020, genre: "Drama", status: "watched", poster, addedAt: t("2026-07-14T10:00:00") + id, watchedAt: seen ? t(seen) : undefined, dated: true, ...(type === "series" ? { seasons: [{ eps: 8, watched: 8 }] } : { runtime: 120 }), ...o });
const LIB = [
  it("movie", "La Mejor", "2026-08-02T22:00", { rating: 5, genre: "Ciencia ficción · Drama", img: "https://image.tmdb.org/t/p/w342/mejor.jpg" }),
  it("movie", "Empatada", "2026-07-20T22:00", { rating: 5, genre: "Drama · Romance" }),
  it("movie", "Regular", "2026-08-10T22:00", { rating: 3, genre: "Comedia" }),
  it("movie", "Bodrio", "2026-10-01T22:00", { rating: 1, genre: "Terror" }),
  it("movie", "Sin Puntuar", "2026-08-20T22:00", { genre: "Película · TMDB", runtime: undefined }),
  it("series", "Serie Top", "2026-11-01T22:00", { rating: 4, genre: "Drama", img: "https://image.tmdb.org/t/p/w342/serie.jpg" }),
  it("series", "Con Temporada Nueva", "2026-09-01T22:00", { rating: 3, status: "watching" }),
  // no cuentan
  it("movie", "De Antes", "2026-08-05T22:00", { past: true, rating: 5, rewatches: 9 }),
  it("movie", "Del Año Pasado", "2025-12-31T23:00", { rating: 5 }),
  it("movie", "Devuelta a Por Ver", "2026-08-06T22:00", { status: "watchlist" }),
  it("series", "Abandonada", "2026-08-07T22:00", { status: "dropped", rating: 1 }),
  it("movie", "Sin Fecha", null, { rating: 5 }),
];
// 4 días seguidos cruzando el cambio de hora de octubre, y uno suelto; 2025 no cuenta
const ACT = { "2025-12-30": 3, "2025-12-31": 3, "2026-07-14": 1, "2026-10-23": 1, "2026-10-24": 2, "2026-10-25": 0, "2026-10-26": 1, "2026-12-22": 1 };

// ─── 1. los números ───
const r = buildRecap(LIB, ACT, 2026);
ok(`1. solo lo visto en 2026: ${r.movies.length} pelis y ${r.series.length} series`, r.movies.length === 5 && r.series.length === 2);
ok("   fuera: de antes, de 2025, devuelta a Por ver, abandonada y sin fecha", ![...r.movies, ...r.series].some((i) => /Antes|Pasado|Devuelta|Abandonada|Sin Fecha/.test(i.title)));
ok(`   ${r.hours} horas de cine (sin duración conocida, 110 min)`, r.hours === Math.round((4 * 120 + 110) / 60));
ok("   empate a 5★: la vista más tarde", r.bestMovies[0].title === "La Mejor" && r.bestSeries[0].title === "Serie Top");
ok("   la peor es «Bodrio» (no la abandonada)", r.worst.title === "Bodrio");
ok(`   géneros: ${r.genres.map(([g, n]) => `${g} ${n}`).join(", ")} (sin «Película · TMDB»)`, r.genres[0].join() === "Drama,4" && !r.genres.some(([g]) => /TMDB|Película/.test(g)));
ok(`   ${r.days} días y racha de ${r.streak} (el cambio de hora no la parte)`, r.days === 6 && r.streak === 4);
ok("   mes grande: agosto, con 3", r.month.index === 7 && r.month.n === 3);
ok("   nota media 3,5 · desde el 14 de julio", r.average === "3,5" && new Date(r.since).getMonth() === 6);
ok("   en enero se habla del año anterior; época: 20 dic – 15 ene", recapYear(new Date(2027, 0, 9)) === 2026 && recapYear(new Date(2027, 1, 1)) === 2027 && recapSeason(new Date(2026, 11, 20)) && recapSeason(new Date(2027, 0, 15)) && !recapSeason(new Date(2027, 0, 16)) && !recapSeason(new Date(2026, 11, 19)));
const vacio = buildRecap([], {}, 2026);
ok("   videoteca vacía: no revienta", vacio.total === 0 && vacio.streak === 0 && vacio.month === null && vacio.since === null);

// ─── 2. la pantalla ───
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const svg = (color) => `<svg xmlns="http://www.w3.org/2000/svg" width="342" height="513"><rect width="342" height="513" fill="${color}"/><circle cx="171" cy="200" r="90" fill="#fff" opacity=".35"/></svg>`;
async function open(now, lib = LIB, size = { width: 390, height: 844 }) {
  const ctx = await browser.newContext({ viewport: size, hasTouch: true, acceptDownloads: true });
  await ctx.route("**/image.tmdb.org/**", (q) => q.fulfill({ contentType: "image/svg+xml", headers: { "access-control-allow-origin": "*" }, body: svg(q.request().url().includes("serie") ? "#0f766e" : "#9f1239") }));
  await ctx.route(/(tvmaze|itunes\.apple|api\.themoviedb)/, (q) => q.abort());
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.setFixedTime(new Date(now));
  await page.goto(PAGE);
  await page.getByRole("button", { name: /Entrar a la sala/ }).waitFor();
  await page.waitForTimeout(200);
  await page.evaluate(([l, a]) => {
    localStorage.setItem("butaca:lib:v1", JSON.stringify(l));
    localStorage.setItem("butaca:activity:v1", JSON.stringify(a));
    localStorage.setItem("butaca:welcome:v1", "1");
  }, [lib, ACT]);
  await page.reload();
  await page.getByText("¿Qué toca hoy?").waitFor();
  await page.waitForTimeout(200);
  return { ctx, page, errors };
}
const tarjeta = (page) => page.getByText(/^✨ Tu 2\d{3}/);
{
  const { ctx, page, errors } = await open("2026-12-23T20:00:00");
  const dlg = page.getByRole("dialog", { name: "Tu 2026 en Butaca" });
  const sig = async () => { await dlg.getByRole("button", { name: "Siguiente" }).click(); await page.waitForTimeout(250); };
  const txt = async () => ((await dlg.textContent()) || "").replace(/\s+/g, " ");
  ok("2. en Hoy sale «✨ Tu 2026 en Butaca»", (await tarjeta(page).count()) === 1);
  await page.screenshot({ path: "shot32-hoy.png" });
  await tarjeta(page).click();
  await page.waitForTimeout(300);
  ok("   portada, sin pedir repaso (todo tiene fecha buena)", (await dlg.count()) === 1 && !(await txt()).includes("Antes, un momento"));
  await page.screenshot({ path: "shot32-0.png" });
  await sig();
  ok("   números: 5 pelis, 10 horas, 2 series, desde el 14 de julio", /5pelis10 horas de cine/.test(await txt()) && /2series terminadas/.test(await txt()) && (await txt()).includes("Desde el 14 de julio"));
  await page.screenshot({ path: "shot32-1.png" });
  await sig();
  ok("   peli del año: «La Mejor»", (await dlg.getByRole("heading", { name: "La Mejor" }).count()) === 1);
  await dlg.getByRole("button", { name: "Elegir Empatada" }).click();
  await page.waitForTimeout(200);
  ok("   …pero mandas tú: eliges «Empatada» y no pasa de página", (await dlg.getByRole("heading", { name: "Empatada" }).count()) === 1);
  await dlg.getByRole("button", { name: "Elegir La Mejor" }).click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: "shot32-2.png" });
  await sig();
  ok("   serie del año: «Serie Top»", (await dlg.getByRole("heading", { name: "Serie Top" }).count()) === 1);
  await dlg.getByRole("button", { name: "Anterior" }).click();
  await page.waitForTimeout(200);
  ok("   tocar a la izquierda vuelve", (await dlg.getByRole("heading", { name: "La Mejor" }).count()) === 1);
  await sig(); await sig();
  ok("   géneros: «Lo tuyo es Drama» y nota media", (await txt()).includes("Lo tuyo esDrama") && (await txt()).includes("★ 3,5"));
  await page.screenshot({ path: "shot32-4.png" });
  await sig();
  ok("   la que no recomiendas: «Bodrio»", (await txt()).includes("Bodrio") && (await txt()).includes("La que menos te gustó"));
  await page.screenshot({ path: "shot32-5.png" });
  await sig();
  ok("   constancia: 6 días, racha 4, agosto", /6días con Butaca4días seguidos/.test(await txt()) && (await txt()).includes("agosto"));
  await sig();
  await page.screenshot({ path: "shot32-7.png" });
  const [dl] = await Promise.all([page.waitForEvent("download"), dlg.getByRole("button", { name: "Compartir mi año" }).click()]);
  const png = readFileSync(await dl.path());
  await dl.saveAs("shot32-imagen.png");
  ok(`   «Compartir mi año»: ${dl.suggestedFilename()} (${png.readUInt32BE(16)}×${png.readUInt32BE(20)})`, dl.suggestedFilename() === "butaca-mi-2026.png" && png.readUInt32BE(16) === 1080 && png.readUInt32BE(20) === 1350);
  await page.evaluate(() => history.back());
  await page.waitForTimeout(450);
  ok("   «atrás» lo cierra; visto entero, ya no sale en Hoy…", (await dlg.count()) === 0 && (await tarjeta(page).count()) === 0);
  await page.getByRole("navigation").getByRole("button", { name: "Stats" }).click();
  await page.waitForTimeout(250);
  ok("   …pero sigue en Stats", (await tarjeta(page).count()) === 1);
  ok("   sin errores de JS", errors.length === 0);
  if (errors.length) console.log(errors);
  await ctx.close();
}
// ─── 3. con títulos por repasar: lo avisa, y al repasarlos cambia ───
{
  const dudosas = LIB.map((i) => (["Regular", "Bodrio"].includes(i.title) ? { ...i, dated: undefined, addedAt: i.watchedAt } : i));
  // «Bodrio» entró en una tanda de Descubrir (algo más añadido un minuto después)
  dudosas.push(it("movie", "Descartada", null, { status: "skipped", addedAt: t("2026-10-01T22:01") }));
  const { ctx, page, errors } = await open("2026-12-23T20:00:00", dudosas);
  await tarjeta(page).click();
  await page.waitForTimeout(300);
  ok("3. avisa: «Hay 2 títulos…», antes de presumir", (await page.getByText(/Hay 2 títulos apuntados como vistos/).count()) === 1);
  await page.screenshot({ path: "shot32-repaso.png" });
  await page.getByRole("button", { name: "Repasarlos" }).click();
  await page.waitForTimeout(300);
  await page.getByRole("dialog", { name: "Repasar vistas" }).getByRole("button", { name: /^Guardar/ }).click();
  await page.waitForTimeout(350);
  const dlg = page.getByRole("dialog", { name: "Tu 2026 en Butaca" });
  ok("   al guardar, vuelves al resumen y el aviso ya no está", (await dlg.count()) === 1 && (await page.getByText(/Antes, un momento/).count()) === 0);
  await dlg.getByRole("button", { name: "Siguiente" }).click();
  await page.waitForTimeout(250);
  ok("   con los números corregidos (4 pelis)", /4pelis/.test(((await dlg.textContent()) || "").replace(/\s+/g, " ")));
  ok("   sin errores de JS", errors.length === 0);
  await ctx.close();
}
// ─── 4. otras fechas, pocos datos y móvil pequeño ───
const [enero, octubre, pocas, chico] = await Promise.all([
  open("2027-01-05T12:00:00"), open("2026-10-28T12:00:00"), open("2026-12-23T12:00:00", LIB.slice(0, 2)), open("2026-12-23T12:00:00", LIB, { width: 360, height: 640 }),
]);
ok("4. el 5 de enero, en Hoy sigue el de 2026", (await enero.page.getByText("✨ Tu 2026 en Butaca").count()) === 1);
ok("   en octubre no molesta en Hoy…", (await tarjeta(octubre.page).count()) === 0);
await octubre.page.getByRole("navigation").getByRole("button", { name: "Stats" }).click();
await octubre.page.waitForTimeout(250);
ok("   …y en Stats es «Tu 2026, hasta ahora»", (await octubre.page.getByText("✨ Tu 2026, hasta ahora").count()) === 1);
ok("   con 2 títulos no hay resumen", (await tarjeta(pocas.page).count()) === 0);
await tarjeta(chico.page).click();
const cabe = [];
for (let n = 0; n < 8; n++) {
  await chico.page.waitForTimeout(150);
  cabe.push(await chico.page.evaluate(() => { const b = document.querySelector('[role=dialog] .animate-fadein'); return b.scrollHeight <= b.clientHeight + 1; }));
  if (n === 2) await chico.page.screenshot({ path: "shot32-chico.png" });
  if (n < 7) await chico.page.getByRole("button", { name: "Siguiente" }).click();
}
ok(`   en un móvil de 360×640 cabe todo (${cabe.filter(Boolean).length} de 8 páginas)`, cabe.every(Boolean));

await browser.close();
console.log(fallos ? `\n${fallos} fallo(s)` : "\ntodo en verde");
process.exit(fallos ? 1 : 0);
