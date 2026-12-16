// Botón «atrás» y nota en la biblioteca.
//
// 1. En Android, «atrás» con una peli abierta SALÍA de la app. Ahora cierra lo de
//    encima (tráiler → ficha → buscador…), desde Pelis/Series/Stats vuelve a Hoy, y
//    solo sale cuando no queda nada. Aquí se simula con history.back(), que es lo
//    que hace el botón de Android (plugin @capacitor/app, src/back.js).
// 2. En «Vistas» se puede ordenar por Mejores/Peores y filtrar por estrellas — para
//    enseñarle a alguien lo que más (o menos) te gustó.
import { chromium } from "playwright-core";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);
const FILE_URL = "file://" + process.cwd() + "/dist/index.html";
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
let fallos = 0;
const ok = (label, cond) => { if (!cond) fallos++; console.log(`${cond ? "✓" : "✗ FALLO"} ${label}`); };

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
await ctx.route("**/api.themoviedb.org/3/search/multi**", (r) =>
  r.fulfill({ json: { results: [
    { id: 500, media_type: "movie", title: "Coherence Online", release_date: "2013-09-19", overview: "Una cena y un cometa.", vote_average: 7.0, poster_path: "/c.jpg" },
  ] } }));
await ctx.route("**/api.themoviedb.org/3/movie/**", (r) =>
  r.fulfill({ json: {
    runtime: 89, genres: [{ name: "Sci-Fi" }],
    videos: { results: [{ site: "YouTube", type: "Trailer", iso_639_1: "es", key: "trailerES" }] },
  } }));
const cards = Array.from({ length: 6 }, (_, i) => ({ id: 700 + i, media_type: "movie", title: `Carta ${i + 1}`, release_date: "2025-01-01", overview: "x", vote_average: 7, poster_path: "/p.jpg" }));
await ctx.route("**/api.themoviedb.org/3/trending/all/week**", (r) => r.fulfill({ json: { results: cards } }));
await ctx.route("**/api.themoviedb.org/3/discover/movie**", (r) => r.fulfill({ json: { results: [] } }));
await ctx.route("**/image.tmdb.org/**", (r) => r.fulfill({ contentType: "image/png", body: PNG }));
await ctx.route("**youtube-nocookie.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<html><body>player</body></html>" }));
await ctx.route(/(tvmaze|itunes\.apple)/, (r) => r.abort());

const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const atras = async () => { await page.evaluate(() => history.back()); await page.waitForTimeout(450); };
const sinGuarda = () => page.evaluate(() => history.state?.butaca !== "capa");
const ficha = () => page.getByRole("button", { name: "Cerrar ficha" }).count();
const buscador = () => page.getByPlaceholder("Busca una peli o serie…").count();
const enHoy = () => page.getByText("¿Qué toca hoy?").count();

await page.goto(FILE_URL + "?demo");
await page.waitForTimeout(700);

// ─── 1. ficha abierta + «atrás» = cierra la ficha, no la app ───
await page.getByText("Severance").first().click();
await page.waitForTimeout(500);
ok("1. ficha de Severance abierta", (await ficha()) === 1);
await atras();
ok("   «atrás» la cierra…", (await ficha()) === 0);
ok("   …y seguimos en la app, en Hoy", page.url().includes("index.html") && (await enHoy()) === 1);
ok("   sin entradas sobrantes en el historial", await sinGuarda());

// cerrar con la X tampoco deja un «atrás» fantasma
await page.getByText("Severance").first().click();
await page.waitForTimeout(400);
await page.getByRole("button", { name: "Cerrar ficha" }).click();
await page.waitForTimeout(450);
ok("   cerrar con la X no deja un «atrás» fantasma", await sinGuarda());

// ─── 2. capas apiladas: tráiler → ficha → buscador ───
await page.getByRole("button", { name: "Stats" }).click();
await page.getByPlaceholder("Pega aquí tu API key…").fill("k");
await page.getByRole("button", { name: /Guardar/ }).click();
await page.waitForTimeout(300);
await page.getByRole("button", { name: "Hoy" }).click();
await page.waitForTimeout(300);
await page.getByRole("button", { name: "Añadir título" }).click();
await page.waitForTimeout(300);
await page.getByPlaceholder("Busca una peli o serie…").fill("coherence online");
await page.waitForTimeout(900);
await page.getByRole("button", { name: "Ver ficha de Coherence Online" }).click();
await page.waitForTimeout(800);
await page.getByRole("button", { name: /Ver tráiler/ }).click();
await page.waitForTimeout(400);
const trailer = () => page.locator("iframe[title='Tráiler de Coherence Online']").count();
ok("2. buscador + ficha + tráiler abiertos", (await trailer()) === 1 && (await ficha()) === 1 && (await buscador()) === 1);
await atras();
ok("   1er «atrás»: solo el tráiler", (await trailer()) === 0 && (await ficha()) === 1);
await atras();
ok("   2º: la ficha (el buscador sigue con tu búsqueda)", (await ficha()) === 0 && (await buscador()) === 1);
await atras();
ok("   3º: el buscador", (await buscador()) === 0 && (await enHoy()) === 1 && (await sinGuarda()));

// ─── 3. vista previa que pasa a ficha (se cierra una capa y se abre otra a la vez) ───
await page.getByRole("button", { name: "Añadir título" }).click();
await page.waitForTimeout(300);
await page.getByPlaceholder("Busca una peli o serie…").fill("coherence online");
await page.waitForTimeout(900);
await page.getByRole("button", { name: "Ver ficha de Coherence Online" }).click();
await page.waitForTimeout(800);
await page.getByRole("dialog").getByRole("button", { name: /^Por ver$/ }).last().click();
await page.waitForTimeout(600);
ok("3. adoptada desde la vista previa: ficha real abierta", (await ficha()) === 1);
await atras();
ok("   «atrás» cierra la ficha", (await ficha()) === 0 && (await buscador()) === 1);
await atras();
ok("   y luego el buscador, sin «atrás» de sobra", (await buscador()) === 0 && (await sinGuarda()));

// ─── 4. pestañas: desde Pelis, «atrás» vuelve a Hoy ───
await page.getByRole("navigation").getByRole("button", { name: "Pelis" }).click();
await page.waitForTimeout(300);
await page.getByText("Dune: Parte Dos").first().click().catch(() => {});
await page.getByRole("button", { name: /^Por ver/ }).first().click();
await page.waitForTimeout(300);
await page.getByText("Dune: Parte Dos").first().click();
await page.waitForTimeout(400);
await atras();
ok("4. en Pelis: «atrás» cierra la ficha y sigue en Pelis", (await ficha()) === 0 && (await page.getByText("Películas", { exact: true }).count()) === 1);
await atras();
ok("   otro «atrás»: vuelve a Hoy", (await enHoy()) === 1 && (await sinGuarda()));

// ─── 5. Descubrir ───
await page.getByText("🔥 Descubrir").click();
await page.waitForTimeout(1200);
ok("5. Descubrir abierto", (await page.getByRole("button", { name: "Ni con un palo" }).count()) === 1);
await atras();
ok("   «atrás» lo cierra", (await page.getByRole("button", { name: "Ni con un palo" }).count()) === 0 && (await enHoy()) === 1);
ok("   sin errores de JS", errors.length === 0);
if (errors.length) console.log(errors);

// ─── 6. Vistas: Mejores / Peores y filtro por estrellas ───
const poster = { from: "#3b4863", to: "#0b0e16", emoji: "🎬" };
const m = (id, title, status, rating) => ({ id, type: "movie", title, year: 2000 + id, genre: "Drama", status, rating, runtime: 100, addedAt: Date.now() - id * 1000, poster });
await page.evaluate((lib) => {
  localStorage.setItem("butaca:lib:v1", JSON.stringify(lib));
  localStorage.setItem("butaca:welcome:v1", "1");
}, [
  m(1, "Cinco Estrellas", "watched", 5), m(2, "Dos Estrellas", "watched", 2), m(3, "Sin Nota", "watched", undefined),
  m(4, "Cuatro Estrellas", "watched", 4), m(5, "Una Estrella", "watched", 1), m(6, "Pendiente", "watchlist", undefined),
]);
await page.goto(FILE_URL);
await page.waitForTimeout(700);
await page.getByRole("navigation").getByRole("button", { name: "Pelis" }).click();
await page.waitForTimeout(300);
await page.getByRole("button", { name: /^Vistas/ }).click();
await page.waitForTimeout(300);
const orden = () => page.locator("div.grid p.text-xs.font-bold").allTextContents();
await page.getByRole("button", { name: "Mejores" }).click();
await page.waitForTimeout(200);
const mejores = await orden();
ok(`6. Mejores: ${mejores.join(" › ")}`, mejores.join("|") === "Cinco Estrellas|Cuatro Estrellas|Dos Estrellas|Una Estrella|Sin Nota");
await page.getByRole("button", { name: "Peores" }).click();
await page.waitForTimeout(200);
const peores = await orden();
ok(`   Peores: ${peores.join(" › ")}`, peores.join("|") === "Una Estrella|Dos Estrellas|Cuatro Estrellas|Cinco Estrellas|Sin Nota");
await page.getByRole("button", { name: "Nota: 5 estrellas" }).click();
await page.waitForTimeout(200);
ok("   filtro ★5: solo la de cinco", (await orden()).join("|") === "Cinco Estrellas");
ok("   sin chip ★3 (no hay ninguna)", (await page.getByRole("button", { name: "Nota: 3 estrellas" }).count()) === 0);
await page.getByRole("button", { name: "Nota: sin nota" }).click();
await page.waitForTimeout(200);
ok("   «Sin nota»: las que aún no has puntuado", (await orden()).join("|") === "Sin Nota");
await page.screenshot({ path: "shot26-nota.png" });
await page.getByRole("button", { name: /^Por ver/ }).click();
await page.waitForTimeout(200);
ok("   en «Por ver» no hay fila de nota ni Mejores/Peores", (await page.getByText("Nota", { exact: true }).count()) === 0 && (await page.getByRole("button", { name: "Mejores" }).count()) === 0);
ok("   y se ve lo de siempre (sin filtros colgados)", (await orden()).join("|") === "Pendiente");
await page.getByRole("button", { name: /^Vistas/ }).click();
await page.waitForTimeout(200);
ok("   al volver a Vistas, el filtro vuelve a «Todas»", (await orden()).length === 5);

await browser.close();
console.log(fallos ? `\n${fallos} fallo(s)` : "\ntodo en verde");
process.exit(fallos ? 1 : 0);
