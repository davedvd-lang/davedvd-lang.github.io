// Guía rápida y fecha del próximo capítulo a la vista (25 dic 2026).
//
// Motivo: el sobrino del usuario y su pareja instalaron Butaca y no sabían que se puede
// ver cuándo sale un capítulo — había que mantenerlo pulsado, y solo lo decía una letra
// diminuta. Guía de cinco pasos (saltable, una vez) y la fecha, además, en la ficha.
import { PAGE } from "./server.mjs";
import { chromium } from "playwright-core";
import { installAndroid } from "./android-bridge.mjs";

const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
let fallos = 0;
const ok = (label, cond) => { if (!cond) fallos++; console.log(`${cond ? "✓" : "✗ FALLO"} ${label}`); };
const poster = { from: "#3b4863", to: "#0b0e16", emoji: "📺" };
const HOY = new Date("2026-12-25T12:00:00");
const ep = (s, e, air) => ({ season_number: s, episode_number: e, air_date: air });
const TV = {
  1: { status: "Returning Series", next_episode_to_air: ep(2, 4, "2026-12-26"), last_episode_to_air: ep(2, 3, "2026-12-19") },
  2: { status: "Returning Series", next_episode_to_air: ep(3, 1, "2027-03-02"), last_episode_to_air: ep(2, 8, "2025-05-01") },
  3: { status: "Ended", next_episode_to_air: null, last_episode_to_air: ep(5, 16, "2013-09-29") },
  4: { status: "Returning Series", next_episode_to_air: null, last_episode_to_air: ep(1, 6, "2026-12-24") },
  5: { status: "In Production", next_episode_to_air: null, last_episode_to_air: null },
};
const LIB = Object.keys(TV).map((id) => ({
  id: +id, tmdbId: +id, type: "series", title: `Serie ${id}`, year: 2020, genre: "Drama", status: "watching", seasons: [{ eps: 8, watched: 2 }], addedAt: 10 - id, poster,
}));
async function abrir({ lib = null, android = false, w = 360, h = 640 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true });
  if (android) await installAndroid(ctx, {});
  const pedidos = [];
  await ctx.route(/api\.themoviedb\.org/, (r) => {
    const u = new URL(r.request().url());
    const id = /\/3\/tv\/(\d+)$/.exec(u.pathname)?.[1];
    if (id && /reviews/.test(u.search)) pedidos.push(id);
    r.fulfill({ json: id ? { seasons: [{ season_number: 1, episode_count: 8 }], reviews: { results: [] }, ...TV[id] } : { results: [] } });
  });
  await ctx.route(/(tvmaze|itunes\.apple|image\.tmdb)/, (r) => r.abort());
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.setFixedTime(HOY);
  await page.goto(PAGE);
  await page.getByRole("button", { name: /Entrar a la sala/ }).waitFor();
  await page.waitForTimeout(150);
  await page.evaluate((lib) => {
    localStorage.setItem("butaca:tmdb-key", "k");
    if (lib) { localStorage.setItem("butaca:lib:v1", JSON.stringify(lib)); localStorage.setItem("butaca:welcome:v1", "1"); }
  }, lib);
  await page.reload();
  await page.waitForTimeout(400);
  return { ctx, page, errors, pedidos };
}
const guia = (p) => p.getByRole("dialog", { name: "Guía rápida" });
const vista = (p) => p.evaluate(() => localStorage.getItem("butaca:tour:v1"));
const sig = async (p) => { await p.getByRole("button", { name: /Siguiente|Entendido/ }).click(); await p.waitForTimeout(120); };

const primeraVez = async () => {
  const { ctx, page, errors } = await abrir({ android: true });
  await page.getByRole("button", { name: /Entrar a la sala/ }).click();
  await page.waitForTimeout(300);
  ok("1. la primera vez, tras la bienvenida, sale la guía", (await guia(page).count()) === 1 && /1 DE 5/.test(await guia(page).innerText()));
  ok("   se puede saltar desde el principio", await page.getByRole("button", { name: "Saltar" }).isVisible());

  await sig(page);
  await page.getByLabel("Capítulo de prueba 5").click();
  ok("2. tocar el 5 marca los de antes", /T1·E5 visto, y los 4 de antes también/.test(await guia(page).innerText()) && /5\/8/.test(await guia(page).innerText()));
  await page.getByLabel("Capítulo de prueba 2").click();
  ok("   con el 2, en singular", /T1·E2 visto, y el de antes también/.test(await guia(page).innerText()));

  await sig(page);
  await page.getByLabel("Capítulo de prueba 6").click();
  ok("3. un toque corto enseña a dejar el dedo puesto", /deja el dedo puesto/.test(await guia(page).innerText()));
  await page.clock.resume?.().catch(() => {});
  const caja = await page.getByLabel("Capítulo de prueba 5").boundingBox();
  await page.mouse.move(caja.x + 8, caja.y + 8);
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
  ok("   y manteniéndolo sale la fecha", /T1·E5 sale el \d+ de \w+/.test(await guia(page).innerText()));

  await sig(page);
  await page.evaluate(() => window.__android.back());
  await page.waitForTimeout(250);
  ok("4. el «atrás» del móvil vuelve un paso, no la cierra", /3 DE 5/.test(await guia(page).innerText().catch(() => "")));
  await page.evaluate(() => window.__android.back());
  await page.waitForTimeout(250);
  ok("   otra vez, otro paso", /2 DE 5/.test(await guia(page).innerText().catch(() => "")));
  for (let i = 0; i < 3; i++) await sig(page);
  await page.getByLabel("Campana de prueba").click();
  ok("5. la campana de prueba explica el aviso, sin encender nada de verdad", /así te avisaría/.test(await guia(page).innerText()) && (await page.evaluate(() => localStorage.getItem("butaca:alerts:v1"))) !== "1");
  const pie = await page.getByRole("button", { name: /Entendido/ }).boundingBox();
  ok("   en un móvil pequeño los botones caben", pie.y + pie.height <= 640);
  await sig(page);
  await page.waitForTimeout(250);
  ok("6. al terminar, «¿Qué has visto ya?»", (await guia(page).count()) === 0 && (await page.getByText("¿Qué has visto ya?").count()) === 1);
  await page.reload();
  await page.waitForTimeout(400);
  ok("   y no vuelve a salir", (await guia(page).count()) === 0 && (await vista(page)) === "1");
  ok("   sin errores de JS", errors.length === 0);
  if (errors.length) console.log(errors);
  await ctx.close();
};

const saltar = async () => {
  const { ctx, page } = await abrir();
  await page.getByRole("button", { name: /Entrar a la sala/ }).click();
  await page.waitForTimeout(250);
  await page.getByRole("button", { name: "Saltar" }).click();
  await page.waitForTimeout(300);
  ok("7. saltarla lleva a los primeros pasos, y no insiste", (await guia(page).count()) === 0 && (await page.getByText("¿Qué has visto ya?").count()) === 1 && (await vista(page)) === "1");
  await ctx.close();
};

const yaLaUsaba = async () => {
  const { ctx, page, errors, pedidos } = await abrir({ lib: LIB, h: 800 });
  ok("8. a quien ya usaba Butaca no se le planta delante: se le ofrece en Hoy", (await guia(page).count()) === 0 && (await page.getByText("¿Sabes todo lo que hace Butaca?").count()) === 1);
  await page.getByRole("button", { name: "Ya me la sé" }).click();
  await page.waitForTimeout(200);
  ok("   «Ya me la sé» la quita para siempre", (await page.getByText("¿Sabes todo lo que hace Butaca?").count()) === 0 && (await vista(page)) === "1");
  await page.getByRole("button", { name: "Stats", exact: true }).click();
  await page.waitForTimeout(250);
  await page.getByRole("button", { name: /Guía rápida/ }).click();
  await page.waitForTimeout(250);
  ok("   y en Stats la tiene siempre", (await guia(page).count()) === 1);
  for (let i = 0; i < 4; i++) await sig(page);
  ok("   en la web no habla de avisos, que no hay", !/aviso|campana/i.test(await guia(page).innerText()));
  await sig(page);
  await page.waitForTimeout(250);
  ok("   al acabar vuelve donde estaba, sin los primeros pasos", (await page.getByText("¿Qué has visto ya?").count()) === 0 && (await page.getByText("Tu tiempo en pantalla").count()) === 1);

  // ─── la fecha, a la vista en la ficha ───
  await page.getByRole("button", { name: "Series", exact: true }).click();
  const linea = async (n) => {
    await page.getByRole("button", { name: new RegExp(`Serie ${n}`) }).first().click();
    await page.waitForTimeout(350);
    const t = await page.getByTestId("episode-news").innerText({ timeout: 600 }).catch(() => "");
    await page.getByRole("button", { name: "Cerrar ficha" }).click();
    await page.waitForTimeout(150);
    return t;
  };
  const casos = [
    [1, /^Próximo capítulo: T2·E4 · Mañana$/], [2, /^Próximo capítulo: T3·E1 · 2 de marzo de 2027$/],
    [3, /^Último capítulo: T5·E16 · 29 de septiembre de 2013 · serie terminada$/], [4, /^Último capítulo: T1·E6 · Ayer · lo siguiente, aún sin fecha$/],
  ];
  for (const [n, re] of casos) { const t = await linea(n); ok(`9. «${t}»`, re.test(t)); }
  ok("   sin datos, no inventa nada", (await linea(5)) === "");

  // al día siguiente se vuelve a preguntar (y el «próximo» ya pasado no se llama próximo)
  const antes = pedidos.length;
  await linea(1);
  ok("   el mismo día no repite la consulta", pedidos.length === antes);
  await page.clock.setFixedTime(new Date("2026-12-27T12:30:00"));
  await page.route(/api\.themoviedb\.org/, (r) => r.abort());
  await page.evaluate(() => { const c = JSON.parse(localStorage.getItem("butaca:extras:v1")); c["series:1"].ts = Date.now(); localStorage.setItem("butaca:extras:v1", JSON.stringify(c)); });
  await page.reload();
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Series", exact: true }).click();
  const t = await linea(1);
  ok(`   dos días después: «${t}»`, /^Último capítulo: T2·E4 · Ayer/.test(t));

  await page.getByRole("button", { name: /Serie 1/ }).first().click();
  await page.waitForTimeout(250);
  ok("10. y la pista de mantener pulsado se lee", (await page.getByText(/mantén pulsado/).count()) === 1);
  ok("   sin errores de JS", errors.length === 0);
  if (errors.length) console.log(errors);
  await ctx.close();
};

await Promise.all([primeraVez(), saltar(), yaLaUsaba()]);
await browser.close();
console.log(fallos ? `\n${fallos} fallo(s)` : "\ntodo en verde");
process.exit(fallos ? 1 : 0);
