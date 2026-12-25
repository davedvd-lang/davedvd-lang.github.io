// Primeros pasos: «¿Qué has visto ya?».
//
// Motivo: en Play Console casi tantas desinstalaciones como instalaciones. Quien
// llegaba nuevo veía la videoteca vacía y tenía que buscar títulos uno a uno antes
// de que Butaca le sirviera de algo. Ahora, tras la bienvenida, toca las carátulas
// de lo que ya ha visto (un toque = vista; dos = por ver / viendo) y arranca con su
// historial — sin inflar la racha ni «vistas este año».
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

const movie = (id, title, poster = `/m${id}.jpg`) => ({ id, title, release_date: "2010-07-16", overview: "x", vote_average: 8, poster_path: poster });
const tv = (id, name) => ({ id, name, first_air_date: "2008-01-20", overview: "x", vote_average: 8.5, poster_path: `/t${id}.jpg` });
// lo de siempre / lo de ahora / en español, con un repetido y uno sin carátula
const SOURCES = {
  "discover/movie": [movie(27205, "Origen"), movie(603, "Matrix"), movie(157336, "Interstellar"), movie(1, "Sin carátula", null)],
  "trending/movie/week": [movie(603, "Matrix"), movie(900, "Estreno de la semana")],
  "discover/movie:es": [movie(1417, "El laberinto del fauno")],
  "discover/tv": [tv(1396, "Breaking Bad"), tv(1399, "Juego de tronos")],
  "trending/tv/week": [tv(95396, "Severance")],
  "discover/tv:es": [tv(71446, "La casa de papel")],
};
const SEASONS = { 1396: [7, 13, 13, 13, 16], 95396: [9, 10] };

async function newCtx({ offline = false, key = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  if (key) await ctx.addInitScript(() => { if (!localStorage.getItem("butaca:tmdb-key")) localStorage.setItem("butaca:tmdb-key", "k"); });
  await ctx.route(/api\.themoviedb\.org\/3\/(discover|trending)\//, (r) => {
    if (offline) return r.abort();
    const u = new URL(r.request().url());
    const path = u.pathname.replace("/3/", "");
    const page = Number(u.searchParams.get("page") || 1);
    const src = path + (u.searchParams.get("with_original_language") ? ":es" : "");
    // página 2 en adelante: títulos nuevos (ids desplazados) para «Ver más»
    const results = (SOURCES[src] || []).map((x) => page === 1 ? x : { ...x, id: x.id + page * 100000, title: x.title && `${x.title} ${page}`, name: x.name && `${x.name} ${page}` });
    r.fulfill({ json: { results } });
  });
  await ctx.route(/api\.themoviedb\.org\/3\/movie\/\d+/, (r) => r.fulfill({ json: { runtime: 148, genres: [{ name: "Ciencia ficción" }] } }));
  await ctx.route(/api\.themoviedb\.org\/3\/tv\/\d+/, (r) => {
    const id = Number(new URL(r.request().url()).pathname.split("/").pop());
    const eps = SEASONS[id] || [8];
    r.fulfill({ json: { genres: [{ name: "Drama" }], seasons: [{ season_number: 0, episode_count: 3 }, ...eps.map((n, i) => ({ season_number: i + 1, episode_count: n }))] } });
  });
  await ctx.route("**/image.tmdb.org/**", (r) => r.fulfill({ contentType: "image/png", body: PNG }));
  await ctx.route(/(tvmaze|itunes\.apple)/, (r) => r.abort());
  return ctx;
}
const tile = (page, name) => page.getByRole("dialog").getByRole("button", { name: new RegExp(`^${name}( —|$)`) });

// ─── 1. estreno: bienvenida → «¿Qué has visto ya?» → videoteca con historial ───
{
  const ctx = await newCtx();
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(FILE_URL);
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: /Entrar a la sala/ }).click();
  await page.getByRole("dialog", { name: "Guía rápida" }).getByRole("button", { name: "Saltar" }).click(); // la guía, en smoke35
  await page.waitForTimeout(800);
  ok("1. tras la bienvenida: «¿Qué has visto ya?»", (await page.getByText("¿Qué has visto ya?").count()) === 1);
  const pelis = await page.getByRole("dialog").locator("button[aria-pressed]").allTextContents();
  ok(`   mezcla de siempre/ahora/español (${pelis.length} carátulas)`, pelis.length === 5 && pelis[0].includes("Origen") && pelis[1].includes("Matrix") && pelis.some((t) => t.includes("El laberinto del fauno")));
  ok("   sin repetidos ni títulos sin carátula", pelis.filter((t) => t.includes("Matrix")).length === 1 && !pelis.some((t) => t.includes("Sin carátula")));
  await page.screenshot({ path: "shot25-rejilla.png" });

  await tile(page, "Origen").click();
  await tile(page, "Matrix").click();
  await tile(page, "Interstellar").click();
  await tile(page, "Interstellar — Vista").click(); // segundo toque: por ver
  ok("   un toque = Vista", (await tile(page, "Origen — Vista").count()) === 1);
  ok("   dos toques en una peli = Por ver", (await tile(page, "Interstellar — Por ver").count()) === 1);
  await tile(page, "Matrix — Vista").click();
  await tile(page, "Matrix — Por ver").click(); // tercer toque: fuera
  ok("   tres toques = desmarcada", (await tile(page, "Matrix").getAttribute("aria-pressed")) === "false");

  await page.getByRole("tab", { name: /Series/ }).click();
  await page.waitForTimeout(300);
  ok("   en Series, dos toques = «la estás viendo»", (await page.getByText("la estás viendo").count()) === 1);
  await tile(page, "Breaking Bad").click();
  await tile(page, "Severance").click();
  await tile(page, "Severance — Vista").click();
  ok("   dos toques en una serie = Viendo", (await tile(page, "Severance — Viendo").count()) === 1);
  ok("   pestañas con su cuenta (Pelis · 2, Series · 2)", (await page.getByRole("tab", { name: "Pelis · 2" }).count()) === 1 && (await page.getByRole("tab", { name: "Series · 2" }).count()) === 1);
  await page.screenshot({ path: "shot25-marcadas.png" });

  await page.getByRole("button", { name: "Añadir 4 a mi videoteca" }).click();
  await page.waitForTimeout(1500);

  // ponerles nota seguidas (antes había que abrirlas de una en una)
  const nota = page.getByRole("dialog", { name: "Poner nota" });
  ok("   al añadirlas, pregunta la nota de las VISTAS (no de las otras)", (await nota.count()) === 1
    && (await nota.getByRole("group").count()) === 2 && (await nota.getByText("Origen").count()) === 1 && (await nota.getByText("Severance").count()) === 0);
  ok("   se puede dejar para luego", (await nota.getByRole("button", { name: "Ahora no" }).count()) === 1 && (await nota.getByRole("button", { name: "Seguir sin poner nota" }).count()) === 1);
  await nota.getByRole("button", { name: "Origen: 3 estrellas" }).click();
  await nota.getByRole("button", { name: "Origen: 5 estrellas" }).click();
  await nota.getByRole("button", { name: "Breaking Bad: 4 estrellas" }).click();
  await nota.getByRole("button", { name: "Breaking Bad: 4 estrellas" }).click(); // la misma: la quita
  const estrella = await nota.getByRole("button", { name: "Origen: 5 estrellas" }).boundingBox();
  ok(`   estrellas de buen tamaño para el dedo (${estrella.width}×${estrella.height}) y dentro`, estrella.width >= 40 && estrella.height >= 40 && estrella.x + estrella.width <= 360);
  await page.screenshot({ path: "shot25-nota.png" });
  ok("   lleva la cuenta", (await nota.getByRole("button", { name: "Listo · 1 de 2 con nota" }).count()) === 1);
  await nota.getByRole("button", { name: "Listo · 1 de 2 con nota" }).click();
  await page.waitForTimeout(300);
  ok("   se cierra y avisa", (await page.getByText("¿Qué has visto ya?").count()) === 0 && (await page.getByText(/¡Listo! 4 en tu videoteca/).count()) === 1);
  const lib = await page.evaluate(() => JSON.parse(localStorage.getItem("butaca:lib:v1")));
  const by = (t) => lib.find((i) => i.title === t);
  ok(`   4 títulos guardados (${lib.map((i) => `${i.title}:${i.status}`).join(", ")})`, lib.length === 4);
  ok("   con su nota: Origen ★5; Breaking Bad, sin nota", by("Origen")?.rating === 5 && !by("Breaking Bad")?.rating);
  ok("   Origen vista, Interstellar por ver", by("Origen")?.status === "watched" && by("Interstellar")?.status === "watchlist");
  ok("   pelis con duración y género reales", by("Origen")?.runtime === 148 && /Ciencia ficción/.test(by("Origen")?.genre));
  const bb = by("Breaking Bad");
  ok("   Breaking Bad: vista, sus 5 temporadas completas", bb?.status === "watched" && bb.seasons.length === 5 && bb.seasons.every((s) => s.watched === s.eps));
  const sev = by("Severance");
  ok("   Severance: viendo, desde el principio (T1: 0 de 9)", sev?.status === "watching" && sev.seasons[0].eps === 9 && sev.seasons[0].watched === 0);
  ok("   sin fecha de visionado (son vistas de antes)", lib.every((i) => !i.watchedAt));
  const act = await page.evaluate(() => JSON.parse(localStorage.getItem("butaca:activity:v1") || "{}"));
  ok("   ni actividad: no inflan la racha ni el récord", Object.keys(act).length === 0);
  ok("   el orden en que las tocaste (Origen arriba)", lib[0].title === "Origen");

  ok("   «Sigues viendo» trae Severance", (await page.getByText("Severance").count()) > 0);
  ok("   «Para esta noche» trae Interstellar", (await page.getByText("Interstellar").count()) > 0);
  await page.screenshot({ path: "shot25-dashboard.png" });

  await page.reload();
  await page.waitForTimeout(700);
  ok("   al reabrir, ni bienvenida ni primeros pasos", (await page.getByText(/Gracias por hacerle/).count()) === 0 && (await page.getByText("¿Qué has visto ya?").count()) === 0);
  await page.getByRole("button", { name: "Stats" }).click();
  await page.waitForTimeout(300);
  ok(`   Stats enseña la versión («${await page.getByText(/^Butaca \d/).textContent().catch(() => "—")}»)`, /^Butaca \d+\.\d+$/.test(await page.getByText(/^Butaca \d/).textContent().catch(() => "")));
  ok("   sin errores de JS", errors.length === 0);
  if (errors.length) console.log(errors);
  await ctx.close();
}

// ─── 2. «Saltar» y volver desde el dashboard vacío; «Ver más» ───
{
  const ctx = await newCtx();
  const page = await ctx.newPage();
  await page.goto(FILE_URL);
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: /Entrar a la sala/ }).click();
  await page.getByRole("dialog", { name: "Guía rápida" }).getByRole("button", { name: "Saltar" }).click(); // la guía, en smoke35
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "Saltar" }).click();
  await page.waitForTimeout(300);
  ok("2. «Saltar» lleva al dashboard vacío", (await page.getByText("Tu butaca está lista").count()) === 1);
  await page.getByRole("button", { name: /Marcar lo que he visto/ }).click();
  await page.waitForTimeout(600);
  ok("   «✓ Marcar lo que he visto» lo vuelve a abrir", (await page.getByText("¿Qué has visto ya?").count()) === 1);
  const antes = await page.getByRole("dialog").locator("button[aria-pressed]").count();
  await page.getByRole("button", { name: "Ver más" }).click();
  await page.waitForTimeout(600);
  const despues = await page.getByRole("dialog").locator("button[aria-pressed]").count();
  ok(`   «Ver más» carga otra página (${antes} → ${despues})`, despues === antes * 2);
  await page.getByRole("button", { name: "Saltar" }).click();
  await page.waitForTimeout(300);
  ok("   saltar no añade nada", await page.evaluate(() => JSON.parse(localStorage.getItem("butaca:lib:v1") || "[]").length === 0));
  await ctx.close();
}

// ─── 3. sin conexión: lo dice y deja pasar ───
{
  const ctx = await newCtx({ offline: true });
  const page = await ctx.newPage();
  await page.goto(FILE_URL);
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: /Entrar a la sala/ }).click();
  await page.getByRole("dialog", { name: "Guía rápida" }).getByRole("button", { name: "Saltar" }).click(); // la guía, en smoke35
  await page.waitForTimeout(800);
  ok("3. sin conexión: aviso en vez de rejilla vacía", (await page.getByText(/no hay conexión/).count()) === 1);
  ok("   el botón no engaña", await page.getByRole("button", { name: "Sin conexión" }).isDisabled());
  await page.getByRole("button", { name: "Saltar" }).click();
  await page.waitForTimeout(300);
  ok("   y se puede seguir", (await page.getByText("Tu butaca está lista").count()) === 1);
  await ctx.close();
}

// ─── 4. sin clave de TMDB (web sin configurar): como antes, sin primeros pasos ───
{
  const ctx = await newCtx({ key: false });
  const page = await ctx.newPage();
  await page.goto(FILE_URL);
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: /Entrar a la sala/ }).click();
  await page.getByRole("dialog", { name: "Guía rápida" }).getByRole("button", { name: "Saltar" }).click(); // la guía, en smoke35
  await page.waitForTimeout(500);
  ok("4. sin TMDB: directo al dashboard, con la guía de siempre", (await page.getByText("¿Qué has visto ya?").count()) === 0 && (await page.getByText(/Añade tu primera peli o serie/).count()) === 1);
  await ctx.close();
}

await browser.close();
console.log(fallos ? `\n${fallos} fallo(s)` : "\ntodo en verde");
process.exit(fallos ? 1 : 0);
