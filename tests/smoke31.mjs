// Lo que ves ahora frente a lo que ya habías visto.
//
// El usuario: «si hago el Tinder de pelis y pongo películas que he visto, son del
// pasado, no tiene por qué ser este año (…) ahora mismo no hay distinción». Descubrir
// les ponía fecha de hoy y falseaba «Vistas en 2026», «Últimas vistas» y el récord.
// Hoy = mié 23 dic 2026, 20:00.
import { PAGE } from "./server.mjs";
import { chromium } from "playwright-core";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
let fallos = 0;
const ok = (label, cond) => { if (!cond) fallos++; console.log(`${cond ? "✓" : "✗ FALLO"} ${label}`); };
const poster = { from: "#3b4863", to: "#0b0e16", emoji: "🎬" };
const t = (s) => new Date(s).getTime();
const peli = (id, title, o) => ({ id, type: "movie", title, year: 2000 + id, genre: "Drama", runtime: 100, status: "watched", poster, ...o });
const LIB = [
  peli(5, "Descartada", { status: "skipped", addedAt: t("2026-10-03T21:02:00") }),
  peli(4, "Tanda Dos", { addedAt: t("2026-10-03T21:01:00"), watchedAt: t("2026-10-03T21:01:00") }),
  peli(3, "Tanda Uno", { addedAt: t("2026-10-03T21:00:00"), watchedAt: t("2026-10-03T21:00:00"), rating: 5 }),
  peli(2, "Cine del Sábado", { addedAt: t("2026-11-14T22:30:00"), watchedAt: t("2026-11-14T22:30:00") }),
  peli(1, "Esperada", { addedAt: t("2026-09-01T10:00:00"), watchedAt: t("2026-12-20T23:00:00") }),
  peli(6, "Primeros Pasos", { addedAt: t("2026-08-01T10:00:00") }),
];
const ACT = { "2026-10-03": 2, "2026-11-14": 1, "2026-12-20": 1, "2026-12-21": 1, "2026-12-22": 1 };

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
const cards = ["Carta Uno", "Carta Dos", "Carta Tres", "Carta Cuatro", "Carta Cinco"].map((title, i) => ({ id: 900 + i, media_type: "movie", title, release_date: "1995-01-01", overview: "x", vote_average: 7, poster_path: "/p.jpg" }));
await ctx.route("**/api.themoviedb.org/3/**", (r) => {
  const p = new URL(r.request().url()).pathname;
  if (p.includes("/trending/all")) return r.fulfill({ json: { results: cards } });
  if (p.includes("/search/multi")) return r.fulfill({ json: { results: [{ id: 800, media_type: "movie", title: "Recién Vista", release_date: "2026-12-01", overview: "x", vote_average: 7, poster_path: "/r.jpg" }, { id: 801, media_type: "tv", name: "Serie Larga", first_air_date: "2015-01-01", overview: "x", vote_average: 8, poster_path: "/s.jpg" }] } });
  if (/\/tv\/801$/.test(p)) return r.fulfill({ json: { genres: [], seasons: [{ season_number: 1, episode_count: 10 }] } });
  r.fulfill({ json: { runtime: 100, genres: [{ name: "Drama" }], results: [] } });
});
await ctx.route("**/image.tmdb.org/**", (r) => r.fulfill({ contentType: "image/png", body: PNG }));
await ctx.route(/(tvmaze|itunes\.apple)/, (r) => r.abort());
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.clock.setFixedTime(new Date("2026-12-23T20:00:00"));
await page.goto(PAGE);
// espera a que la app haya arrancado (vacía): si se escribe mientras monta, su primer
// guardado —la videoteca vacía— pisa los datos de prueba
await page.getByRole("button", { name: /Entrar a la sala/ }).waitFor();
await page.waitForTimeout(200);
await page.evaluate(([lib, act]) => {
  localStorage.setItem("butaca:lib:v1", JSON.stringify(lib));
  localStorage.setItem("butaca:activity:v1", JSON.stringify(act));
  localStorage.setItem("butaca:welcome:v1", "1");
  localStorage.setItem("butaca:tmdb-key", "k");
}, [LIB, ACT]);
await page.reload();
await page.waitForTimeout(600);

const nav = async (name) => { await page.getByRole("navigation").getByRole("button", { name }).click(); await page.waitForTimeout(250); };
const stat = async (label) => ((await page.getByText(label, { exact: true }).locator("xpath=..").textContent()) || "").replace(label, "").trim();
const lib = () => page.evaluate(() => JSON.parse(localStorage.getItem("butaca:lib:v1")));
const de = async (title) => (await lib()).find((i) => i.title === title);
const act = () => page.evaluate(() => JSON.parse(localStorage.getItem("butaca:activity:v1"))["2026-12-23"]);
const ultimas = () => page.locator("section", { has: page.getByRole("heading", { name: "Últimas vistas" }) }).locator("p.truncate").allTextContents();

// ─── 1. repaso de lo que ya estaba apuntado ───
ok(`1. «Últimas vistas» va por cuándo las viste: ${(await ultimas()).join(" › ")}`, (await ultimas())[0] === "Esperada" && !(await ultimas()).includes("Primeros Pasos"));
await nav("Stats");
ok("   antes del repaso: 4 «vistas en 2026» y récord 2", (await stat("Vistas en 2026")) === "4" && (await stat("Récord en un día")) === "2 caps");
await page.getByText("¿Cuándo las viste?").click();
await page.waitForTimeout(300);
const rep = page.getByRole("dialog", { name: "Repasar vistas" });
const etiquetas = await rep.locator("button[aria-pressed]").evaluateAll((b) => b.map((x) => x.getAttribute("aria-label")));
ok(`   el repaso trae solo las dudosas: ${etiquetas.join(" | ")}`, etiquetas.length === 3 && !etiquetas.some((e) => /Esperada|Primeros/.test(e)));
ok("   preselección: la tanda de Descubrir, de antes; la suelta, con su fecha", etiquetas.includes("Tanda Uno — de antes") && etiquetas.includes("Tanda Dos — de antes") && etiquetas.includes("Cine del Sábado — vista 14 nov"));
await page.screenshot({ path: "shot31-repaso.png" });
await rep.getByRole("button", { name: /^Guardar/ }).click();
await page.waitForTimeout(400);
ok("   después: 2 «vistas en 2026» y récord 1", (await stat("Vistas en 2026")) === "2" && (await stat("Récord en un día")) === "1 caps");
ok("   sin perder nada: nota, total y la fecha original", (await de("Tanda Uno")).rating === 5 && (await de("Tanda Uno")).watchedAt === t("2026-10-03T21:00:00") && (await stat("Películas vistas")) === "5");
ok("   la racha no se toca (3 días)", (await stat("Racha actual")) === "3 días");
ok("   y la tarjeta desaparece", (await page.getByText("¿Cuándo las viste?").count()) === 0);

// ─── 2. Descubrir: «vista» = de antes ───
await nav("Hoy");
await page.getByText("🔥 Descubrir").click();
await page.waitForTimeout(900);
await page.getByRole("button", { name: "Marcar como vista" }).click();
await page.waitForTimeout(700);
ok("2. Descubrir ➡ vista: «ya la habías visto»", (await page.getByText("«Carta Uno» · ya la habías visto").count()) === 1);
ok("   sin fecha y sin sumar al día", (await de("Carta Uno")).past === true && !(await de("Carta Uno")).watchedAt && (await act()) === 0);
await page.screenshot({ path: "shot31-deck.png" });
await page.getByRole("button", { name: "Marcar como vista" }).click();
await page.waitForTimeout(700);
await page.getByRole("button", { name: /La acabas de ver/ }).click();
await page.waitForTimeout(300);
ok("   «¿La acabas de ver?» le pone la de hoy", (await de("Carta Dos")).watchedAt === t("2026-12-23T20:00:00") && (await act()) === 1);
await page.getByRole("button", { name: /Deshacer/ }).click();
await page.waitForTimeout(500);
ok("   deshacerla la quita y descuenta, y el día sigue contando por la otra", !(await de("Carta Dos")) && (await act()) === 0);
await page.getByText("Carta Dos").first().click();
await page.waitForTimeout(700);
await page.getByRole("dialog").last().getByRole("button", { name: /^Vista$/ }).click();
await page.waitForTimeout(500);
ok("   también desde la ficha de una carta: «Vista hace tiempo»", (await page.getByText("Vista hace tiempo").count()) === 1 && (await de("Carta Dos")).past === true);
await page.getByRole("button", { name: "Cerrar ficha" }).click();
await page.waitForTimeout(300);
await page.getByRole("button", { name: "Cerrar Descubrir" }).click();
await page.waitForTimeout(450);
ok("   «Últimas vistas» no se llena de Descubrir", !(await ultimas()).some((x) => x.startsWith("Carta")));
await nav("Stats");
ok("   ni «Vistas en 2026» (siguen 2); la racha sí continúa (4 días)", (await stat("Vistas en 2026")) === "2" && (await stat("Racha actual")) === "4 días");

// ─── 3. buscador = la acabas de ver, y la fecha se puede cambiar ───
await page.getByRole("button", { name: "Añadir título" }).click();
await page.waitForTimeout(300);
await page.getByPlaceholder("Busca una peli o serie…").fill("recien");
await page.waitForTimeout(800);
await page.getByRole("button", { name: "Ver ficha de Recién Vista" }).click();
await page.waitForTimeout(600);
await page.getByRole("dialog").last().getByRole("button", { name: /^Vista$/ }).click();
await page.waitForTimeout(500);
ok("3. desde el buscador: «Vista el 23 de diciembre de 2026»", (await page.getByText("Vista el 23 de diciembre de 2026").count()) === 1 && (await act()) === 1);
await page.screenshot({ path: "shot31-ficha.png" });
await page.getByRole("button", { name: "Cambiar cuándo la viste" }).click();
await page.getByRole("button", { name: "Hace tiempo", exact: true }).click();
await page.waitForTimeout(300);
ok("   «Hace tiempo»: fuera de hoy", (await page.getByText("Vista hace tiempo").count()) === 1 && (await act()) === 0);
await page.getByRole("button", { name: "Cambiar cuándo la viste" }).click();
await page.getByLabel("Otra fecha").fill("2025-08-15");
await page.waitForTimeout(300);
ok("   u otra fecha: «Vista el 15 de agosto de 2025»", (await page.getByText("Vista el 15 de agosto de 2025").count()) === 1);
await page.getByLabel("Otra fecha").fill("2030-01-01");
await page.waitForTimeout(200);
ok("   una fecha futura no cuela", (await page.getByText("Vista el 15 de agosto de 2025").count()) === 1);
await page.getByRole("dialog").last().getByRole("button", { name: /^Vista$/ }).click();
await page.waitForTimeout(300);
ok("   volver a tocar «Vista» no le cambia la fecha", (await page.getByText("Vista el 15 de agosto de 2025").count()) === 1);
await page.getByRole("button", { name: "Cerrar ficha" }).click();
await page.waitForTimeout(300);
await page.getByRole("button", { name: "Ver ficha de Serie Larga" }).click();
await page.waitForTimeout(600);
await page.getByRole("button", { name: "Episodio 8 temporada 1" }).click();
await page.waitForTimeout(400);
ok("   «voy por el T1·E8» cuenta 1 capítulo hoy, no 8", (await act()) === 1);
await page.getByRole("button", { name: "Cerrar ficha" }).click();
await page.waitForTimeout(300);
await page.getByRole("button", { name: "Cerrar buscador" }).click();
await page.waitForTimeout(450);

// ─── 4. la pestaña Vistas las separa ───
await nav("Pelis");
await page.getByRole("button", { name: /^Vistas/ }).click();
await page.waitForTimeout(300);
const titulos = await page.locator("div.grid p.text-xs.font-bold").allTextContents();
ok(`4. Vistas: ${titulos.join(" › ")}`, titulos.slice(0, 3).join("|") === "Esperada|Cine del Sábado|Recién Vista");
ok("   y aparte, «De antes»", (await page.getByRole("region", { name: "De antes" }).locator("p.text-xs.font-bold").allTextContents()).sort().join("|") === "Carta Dos|Carta Uno|Primeros Pasos|Tanda Dos|Tanda Uno");
ok("   con la fecha debajo: «vista 20 dic», «vista ago 2025»", (await page.getByText("2001 · vista 20 dic").count()) === 1 && (await page.getByText(/2026 · vista ago 2025/).count()) === 1);
await page.screenshot({ path: "shot31-vistas.png", fullPage: true });
await nav("Stats");
ok("   lo nuevo no vuelve a pedir repaso", (await page.getByText("¿Cuándo las viste?").count()) === 0);
ok("   sin errores de JS", errors.length === 0);
if (errors.length) console.log(errors);

await browser.close();
console.log(fallos ? `\n${fallos} fallo(s)` : "\ntodo en verde");
process.exit(fallos ? 1 : 0);
