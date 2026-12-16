// Opiniones en español en la ficha.
//
// Un compañero del usuario quería «críticas y opiniones, como Letterboxd». Sin
// servidores ni cuentas: reseñas de usuarios de TMDB, SOLO en español (se piden con
// language=es-ES y además se filtran aquí), y siempre el salto a FilmAffinity.
import { chromium } from "playwright-core";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);
const FILE_URL = "file://" + process.cwd() + "/dist/index.html";
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
let fallos = 0;
const ok = (label, cond) => { if (!cond) fallos++; console.log(`${cond ? "✓" : "✗ FALLO"} ${label}`); };

const LARGA = "La primera hora es una maravilla y la fotografía de las escenas del desierto es de lo mejor que se ha visto en el cine de los últimos años. ".repeat(4)
  + "Pero el final se alarga demasiado y la música, que al principio funciona, acaba por cansar.";
const REVIEWS = {
  501: [
    { author: "cinefila_madrid", author_details: { name: "Lucía", rating: 8 }, created_at: "2024-03-10T10:00:00Z",
      content: "**Una película preciosa**, pero el final es muy previsible.\r\n\r\nLo mejor: la [música](https://ejemplo.com) y la fotografía de las escenas del desierto." },
    { author: "moviebuff", author_details: { name: "John", rating: 6 }, created_at: "2024-02-01T10:00:00Z",
      content: "This movie is a masterpiece and the ending of the film was not what I expected, but it is worth it." },
    { author: "pablo", author_details: { name: "", rating: null }, created_at: "2023-12-24T10:00:00Z", content: LARGA },
  ],
  502: [
    { author: "critic", author_details: { name: "Ann", rating: 9 }, created_at: "2024-01-01T10:00:00Z",
      content: "One of the best films of the decade, and the cast is excellent in every single scene that they have." },
  ],
};
let extrasCalls = [];

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
await ctx.route("**/api.themoviedb.org/3/search/multi**", (r) =>
  r.fulfill({ json: { results: [
    { id: 501, media_type: "movie", title: "Dunas Eternas", release_date: "2024-03-01", overview: "Arena.", vote_average: 8.1, poster_path: "/d.jpg" },
    { id: 502, media_type: "movie", title: "Peli Inglesa", release_date: "2020-01-01", overview: "x", vote_average: 7, poster_path: "/i.jpg" },
  ] } }));
await ctx.route(/api\.themoviedb\.org\/3\/movie\/\d+/, (r) => {
  const u = new URL(r.request().url());
  const id = Number(u.pathname.split("/").pop());
  if (u.searchParams.get("append_to_response")) extrasCalls.push(u);
  r.fulfill({ json: { runtime: 120, genres: [{ name: "Drama" }], reviews: { results: REVIEWS[id] || [] } } });
});
await ctx.route("**/api.themoviedb.org/3/{trending,discover}/**", (r) => r.fulfill({ json: { results: [] } }));
await ctx.route("**/image.tmdb.org/**", (r) => r.fulfill({ contentType: "image/png", body: PNG }));
await ctx.route(/(tvmaze|itunes\.apple)/, (r) => r.abort());

const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(FILE_URL + "?demo");
await page.waitForTimeout(600);
ok("0. sin datos de TMDB (títulos de ejemplo) no sale «Opiniones»", await (async () => {
  await page.getByText("Severance").first().click();
  await page.waitForTimeout(400);
  const n = await page.getByRole("region", { name: "Opiniones" }).count();
  await page.getByRole("button", { name: "Cerrar ficha" }).click();
  await page.waitForTimeout(300);
  return n === 0;
})());

await page.getByRole("button", { name: "Stats" }).click();
await page.getByPlaceholder("Pega aquí tu API key…").fill("k");
await page.getByRole("button", { name: /Guardar/ }).click();
await page.waitForTimeout(300);
// una ficha guardada en caché ANTES de que hubiera opiniones: debe pedirse de nuevo
await page.evaluate(() => localStorage.setItem("butaca:extras:v1", JSON.stringify({
  "movie:501": { ts: Date.now(), data: { providers: [], cast: [], director: "", trailer: "" } },
})));
await page.getByRole("button", { name: "Añadir título" }).click();
await page.waitForTimeout(300);
await page.getByPlaceholder("Busca una peli o serie…").fill("dunas");
await page.waitForTimeout(900);
await page.getByRole("button", { name: "Ver ficha de Dunas Eternas" }).click();
await page.waitForTimeout(900);

const op = page.getByRole("region", { name: "Opiniones" });
ok("1. la ficha trae «Opiniones»", (await op.count()) === 1);
const call = extrasCalls.find((u) => u.pathname.endsWith("/501"));
ok("   en la misma petición que los extras, en español", !!call && call.searchParams.get("append_to_response").includes("reviews") && call.searchParams.get("language") === "es-ES");
ok("   la caché de antes (sin opiniones) se renueva", !!call);
ok("   la de Lucía, con su nota (★ 8/10)", (await op.getByText("Lucía").count()) === 1 && (await op.getByText("★ 8/10").count()) === 1);
ok("   la inglesa de John, fuera", (await op.getByText("John").count()) === 0 && (await op.getByText(/masterpiece/).count()) === 0);
const txt = await op.textContent();
ok("   sin markdown a la vista (** ni [enlaces](…))", !txt.includes("**") && !txt.includes("](") && txt.includes("Una película preciosa") && txt.includes("la música y la fotografía"));
const cabecera = (await op.locator("article").nth(1).locator("p").first().textContent()) || "";
ok(`   sin nombre ni nota: usa el usuario, sin «★» («${cabecera}»)`, cabecera.startsWith("pablo") && !cabecera.includes("★"));
const larga = op.locator("article").nth(1).locator("p").nth(1);
ok("   la larga sale recortada…", ((await larga.getAttribute("class")) || "").includes("line-clamp-4"));
await op.getByRole("button", { name: "Leer más" }).click();
await page.waitForTimeout(200);
ok("   …y «Leer más» la despliega", !((await larga.getAttribute("class")) || "").includes("line-clamp-4") && (await op.getByRole("button", { name: "Leer menos" }).count()) === 1);
const fa = op.getByRole("link", { name: /FilmAffinity/ });
ok("   enlace a FilmAffinity con el título buscado", ((await fa.getAttribute("href")) || "") === "https://www.filmaffinity.com/es/search.php?stext=Dunas%20Eternas" && (await fa.getAttribute("target")) === "_blank");
await op.scrollIntoViewIfNeeded();
await page.screenshot({ path: "shot27-opiniones.png" });
const cache = await page.evaluate(() => JSON.parse(localStorage.getItem("butaca:extras:v1"))["movie:501"].data.reviews);
ok("   en caché solo las españolas (2)", cache.length === 2);
await page.getByRole("button", { name: "Cerrar ficha" }).click();
await page.waitForTimeout(300);

// sin ninguna en español: lo dice, y FilmAffinity sigue ahí
await page.getByRole("button", { name: "Ver ficha de Peli Inglesa" }).click();
await page.waitForTimeout(900);
const op2 = page.getByRole("region", { name: "Opiniones" });
ok("2. sin opiniones en español: «Aún nadie ha escrito…»", (await op2.getByText(/Aún nadie ha escrito una opinión en español/).count()) === 1);
ok("   ni rastro de la inglesa", (await op2.getByText("Ann").count()) === 0);
ok("   y el enlace a FilmAffinity", (await op2.getByRole("link", { name: /FilmAffinity/ }).count()) === 1);
ok("   sin errores de JS", errors.length === 0);
if (errors.length) console.log(errors);

await browser.close();
console.log(fallos ? `\n${fallos} fallo(s)` : "\ntodo en verde");
process.exit(fallos ? 1 : 0);
