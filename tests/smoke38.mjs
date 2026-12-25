// Descubrir y la ficha, legibles (25 dic 2026, capturas del usuario): la carta salía en
// coreano o chino y vacía, aunque su ficha ya enseñaba el título en inglés; y el reparto
// y la dirección no había forma de leerlos.
import { PAGE } from "./server.mjs";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
let fallos = 0;
const ok = (label, cond) => { if (!cond) fallos++; console.log(`${cond ? "✓" : "✗ FALLO"} ${label}`); };
const res = (id, tipo, titulo, overview) => ({ id, media_type: tipo, [tipo === "tv" ? "name" : "title"]: titulo, [tipo === "tv" ? "first_air_date" : "release_date"]: "2026-10-21", overview, vote_average: 3.5, poster_path: `/${id}.jpg` });
const CARTAS = [
  res(1, "movie", "눈 둘 데가 없네", ""),
  res(2, "tv", "她们的罪名", ""),
  res(3, "movie", "Una de aquí", "Con su sinopsis en español."),
  res(4, "movie", "Sin nada", ""),
];
const ES = {
  1: { runtime: 73, genres: [{ name: "Drama" }], overview: "", credits: { cast: [{ id: 11, name: "김민희" }, { id: 12, name: "Actriz Legible" }], crew: [{ id: 13, job: "Director", name: "홍상수" }] } },
  2: { seasons: [{ season_number: 1, episode_count: 26 }], genres: [], overview: "", credits: { cast: [{ id: 21, name: "吴佳怡" }] }, created_by: [] },
  3: { runtime: 90, genres: [], overview: "Con su sinopsis en español.", credits: { cast: [{ id: 31, name: "Ana Ruiz" }], crew: [] } },
  4: { runtime: 90, genres: [], overview: "", credits: { cast: [], crew: [] } },
};
const EN = {
  1: { title: "Nowhere to Lay My Eyes", overview: "A quiet film.", credits: { cast: [{ id: 11, name: "Kim Min-hee" }, { id: 12, name: "Otro nombre" }], crew: [{ id: 13, job: "Director", name: "Hong Sang-soo" }] } },
  2: { name: "Their Convicted Crime", overview: "An English text.", translations: { translations: [{ iso_639_1: "es", iso_3166_1: "MX", data: { overview: "Dos mujeres y un crimen." } }] }, credits: { cast: [{ id: 21, name: "吴佳怡" }] } },
  4: { title: "Sin nada", overview: "" },
};
let enIngles = [];
let lento = false;
async function abrir() {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true });
  enIngles = [];
  await ctx.route(/api\.themoviedb\.org/, async (r) => {
    const u = new URL(r.request().url());
    if (/trending/.test(u.pathname)) return r.fulfill({ json: { results: u.searchParams.get("page") === "1" ? CARTAS : [] } });
    if (/search\/multi/.test(u.pathname)) return r.fulfill({ json: { results: CARTAS.slice(0, 2) } });
    const id = /\/3\/(?:tv|movie)\/(\d+)$/.exec(u.pathname)?.[1];
    if (id && u.searchParams.get("language") === "en-US") { enIngles.push(+id); if (lento) await new Promise((s) => setTimeout(s, 6000)); return r.fulfill({ json: EN[id] || {} }).catch(() => {}); }
    return r.fulfill({ json: id ? { reviews: { results: [] }, ...ES[id] } : { results: [] } });
  });
  await ctx.route(/(tvmaze|itunes\.apple|image\.tmdb)/, (r) => r.abort());
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.addInitScript(() => { localStorage.setItem("butaca:welcome:v1", "1"); localStorage.setItem("butaca:tour:v1", "1"); localStorage.setItem("butaca:tmdb-key", "k"); });
  await page.goto(PAGE);
  await page.waitForTimeout(500);
  return { ctx, page };
}
const carta = (page) => page.locator("[role=dialog] .touch-none").first();
const descubrir = async (page) => { await page.getByText("🔥 Descubrir").click(); };

{
  const { ctx, page } = await abrir();
  await descubrir(page);
  await page.waitForTimeout(1200);
  let t = await carta(page).innerText();
  ok("1. la carta sale ya con el título que se puede leer", /Nowhere to Lay My Eyes/.test(t) && !/눈/.test(t));
  ok("   y sin quedarse vacía: la sinopsis en inglés, avisando", /en inglés\s*A quiet film\./i.test(t));
  await page.screenshot({ path: "shot38-carta.png" });
  await carta(page).click();
  await page.waitForTimeout(700);
  const f = await page.getByRole("dialog").last().innerText();
  ok("2. en la ficha, dirección y reparto con nombres legibles", /Dirección: Hong Sang-soo/.test(f) && /Reparto: Kim Min-hee, Actriz Legible/.test(f));
  ok("   y la sinopsis, con su aviso", /en inglés\s*A quiet film\./i.test(f));
  await page.getByRole("dialog").last().getByRole("button", { name: "Por ver", exact: true }).click();
  await page.waitForTimeout(500);
  const lib = await page.evaluate(() => JSON.parse(localStorage.getItem("butaca:lib:v1")));
  ok("   al guardarla conserva el título y el aviso", lib[0].title === "Nowhere to Lay My Eyes" && lib[0].synopsisEn === true);
  await page.getByRole("button", { name: "Cerrar ficha" }).click().catch(() => {});
  await page.waitForTimeout(400);

  t = await carta(page).innerText();
  ok(`3. si hay otra traducción al español, esa antes que la inglesa`, /Their Convicted Crime/.test(t) && /Dos mujeres y un crimen/.test(t) && !/en inglés/i.test(t));
  await carta(page).click();
  await page.waitForTimeout(600);
  ok("   un nombre sin versión legible se queda como está", /Reparto: 吴佳怡/.test(await page.getByRole("dialog").last().innerText()));
  await page.getByRole("button", { name: "Cerrar ficha" }).click();
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "No me interesa" }).last().click();
  await page.waitForTimeout(500);
  t = await carta(page).innerText();
  ok("4. las que ya estaban en español, igual que siempre", /Una de aquí/.test(t) && /Con su sinopsis en español/.test(t) && !enIngles.includes(3));
  await page.getByRole("button", { name: "No me interesa" }).last().click();
  await page.waitForTimeout(500);
  ok("   y si no hay sinopsis en ningún idioma, lo dice", /Aún no tiene sinopsis/.test(await carta(page).innerText()));
  await page.getByRole("button", { name: "Cerrar Descubrir" }).click();
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "Añadir título" }).click();
  await page.getByPlaceholder("Busca una peli o serie…").fill("crime");
  await page.waitForTimeout(1100);
  ok("5. en el buscador, también", (await page.getByText("Their Convicted Crime").count()) >= 1 && (await page.getByText("她们的罪名").count()) === 0);
  ok("   sin errores de JS", page.errors.length === 0);
  if (page.errors.length) console.log(page.errors);
  await ctx.close();
}
{
  lento = true;
  const { ctx, page } = await abrir();
  await descubrir(page);
  await page.waitForTimeout(3600);
  ok("6. si TMDB va lento, no se espera más de la cuenta: sale como venga", /눈 둘 데가 없네/.test(await carta(page).innerText()));
  await ctx.close();
}
await browser.close();
console.log(fallos ? `\n${fallos} fallo(s)` : "\ntodo en verde");
process.exit(fallos ? 1 : 0);
