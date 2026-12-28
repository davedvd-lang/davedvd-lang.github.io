// El camino REAL de Android: puente nativo y @capacitor/core auténticos (ver
// android-bridge.mjs); solo se simulan las respuestas del sistema.
//
// Motivo: la 1.8 pasó 29 tests en verde con los avisos rotos en el móvil — el plugin
// simulado de smoke29 es un objeto normal y no un proxy de Capacitor. Hoy = 17 dic 2026.
import { PAGE } from "./server.mjs";
import { chromium } from "playwright-core";
import { installAndroid } from "./android-bridge.mjs";

const URL_ = PAGE;
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
let fallos = 0;
const ok = (label, cond) => { if (!cond) fallos++; console.log(`${cond ? "✓" : "✗ FALLO"} ${label}`); };
const poster = { from: "#3b4863", to: "#0b0e16", emoji: "📺" };
const LIB = [
  { id: 1, type: "series", title: "Severance", year: 2022, tmdbId: 95396, status: "watching", genre: "Drama", seasons: [{ eps: 9, watched: 2 }], addedAt: 2, poster },
  { id: 2, type: "series", title: "Fleabag", year: 2016, tmdbId: 67070, status: "watched", genre: "Drama", seasons: [{ eps: 6, watched: 6 }], addedAt: 1, poster },
];
const TV = {
  95396: { status: "Returning Series", next_episode_to_air: { season_number: 2, episode_number: 4, air_date: "2026-12-18", name: "Woe's Hollow" } },
  67070: { status: "Returning Series", next_episode_to_air: { season_number: 3, episode_number: 1, air_date: "2027-01-05", name: "" } },
};
async function open(opts) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await installAndroid(ctx, opts);
  await ctx.route(/api\.themoviedb\.org/, (r) => {
    const m = new URL(r.request().url()).pathname.match(/\/3\/tv\/(\d+)$/);
    r.fulfill({ json: m ? { seasons: [{ season_number: 1, episode_count: 9 }], ...TV[m[1]] } : { results: [] } });
  });
  await ctx.route(/(tvmaze|itunes\.apple|image\.tmdb)/, (r) => r.abort());
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.setFixedTime(new Date("2026-12-17T12:00:00"));
  await page.goto(URL_);
  // espera a que la app haya arrancado (vacía): si se escribe mientras monta, su primer
  // guardado —la videoteca vacía— pisa los datos de prueba
  await page.getByRole("button", { name: /Entrar a la sala/ }).waitFor();
  await page.waitForTimeout(200);
  await page.evaluate((lib) => {
    localStorage.setItem("butaca:lib:v1", JSON.stringify(lib));
    localStorage.setItem("butaca:welcome:v1", "1");
    localStorage.setItem("butaca:tmdb-key", "k");
  }, LIB);
  await page.reload();
  await page.waitForTimeout(700);
  return { ctx, page, errors };
}
const nav = (page, name) => page.getByRole("navigation").getByRole("button", { name }).click();
const sw = (page) => page.getByRole("switch", { name: "Avisos de capítulos" });
const android = (page) => page.evaluate(() => ({ log: window.__android.log, pending: window.__android.pending, channel: window.__android.channel, minimized: window.__android.minimized }));
// espera a que la app haya programado `n` avisos en ESTA carga (tiempos fijos fallaban
// de vez en cuando con la máquina ocupada)
const programados = (page, n) => page.waitForFunction((n) => window.__android.log.includes("LocalNotifications.schedule") && window.__android.pending.length === n, n, { timeout: 10000 }).catch(() => {});
const interruptor = (page, v) => page.waitForFunction((v) => document.querySelector('[role=switch][aria-label="Avisos de capítulos"]')?.getAttribute("aria-checked") === v, v, { timeout: 8000 }).catch(() => {});
const atras = async (page) => { await page.evaluate(() => window.__android.back()); await page.waitForTimeout(450); };

// ─── 1. avisos, de punta a punta ───
{
  const { ctx, page, errors } = await open();
  ok("0. la app se cree en Android (puente real)", await page.evaluate(() => window.Capacitor.getPlatform() === "android"));
  await page.getByRole("button", { name: "Abrir Novedades" }).click();
  await page.waitForTimeout(500);
  await page.getByText("¿Te aviso cuando salgan?").click();
  await programados(page, 2);
  await page.waitForTimeout(200);
  let a = await android(page);
  ok("1. activar pide permiso a Android", a.log.includes("LocalNotifications.requestPermissions"));
  ok(`   y programa ${a.pending.length}: ${a.pending.map((n) => `${n.title} — ${n.body}`).join(" | ")}`, a.pending.length === 2);
  const sev = a.pending.find((n) => n.title === "Severance");
  ok("   con la hora en el formato que espera Android (18 dic, 10:00)", sev && new Date(sev.schedule.at).getTime() === new Date(2026, 11, 18, 10).getTime() && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(sev.schedule.at));
  ok("   en el canal «Capítulos nuevos»", a.channel?.id === "capitulos" && sev?.channelId === "capitulos");

  await page.reload();
  await programados(page, 2);
  a = await android(page);
  ok("   al reabrir la app siguen siendo 2 (se cancelan y reprograman)", a.pending.length === 2 && a.log.includes("LocalNotifications.cancel"));

  ok("   sin abrir los Ajustes de «Alarmas y recordatorios» (ni al activar ni al reabrir)", (await page.evaluate(() => window.__android.settingsOpened)) === 0);

  // la campana de una serie
  const campana = () => page.getByRole("switch", { name: "Avisos de Severance", exact: true }).first();
  await page.getByRole("button", { name: "Abrir Novedades" }).click();
  await page.waitForTimeout(500);
  await campana().click();
  await page.waitForTimeout(300);
  a = await android(page);
  ok("1b. quitar la campana de Severance: su aviso se cancela al momento, el de Fleabag sigue", a.pending.length === 1 && a.pending[0].title === "Fleabag" && (await campana().getAttribute("aria-checked")) === "false");
  await page.reload();
  await programados(page, 1);
  ok("   y no vuelve al reabrir la app", (await android(page)).pending.every((n) => n.title !== "Severance"));
  ok("   queda guardado en la videoteca (entra en la copia y al exportar)", await page.evaluate(() => JSON.parse(localStorage.getItem("butaca:lib:v1")).find((i) => i.title === "Severance").alerts === false));
  await page.getByText("Severance").first().click();
  await page.waitForTimeout(500);
  ok("   su ficha dice «Sin avisos de esta serie»", (await page.getByText("Sin avisos de esta serie").count()) === 1);
  await campana().click();
  await programados(page, 2);
  ok("   encenderla desde la ficha la reprograma", (await android(page)).pending.some((n) => n.title === "Severance") && (await page.getByText("Te aviso de cada capítulo nuevo").count()) === 1);
  await page.screenshot({ path: "shot30-ficha.png" });
  await page.getByRole("button", { name: "Cerrar ficha" }).click();
  await page.waitForTimeout(450);

  await page.evaluate(() => window.__android.emit("LocalNotifications", "localNotificationActionPerformed", { actionId: "tap", notification: window.__android.pending.find((n) => n.title === "Severance") }));
  await page.waitForTimeout(500);
  ok("2. tocar el aviso abre la ficha de Severance", (await page.getByRole("button", { name: "Cerrar ficha" }).count()) === 1 && (await page.getByRole("dialog").getByText("Severance").count()) > 0);

  // ─── botón físico ───
  await atras(page);
  ok("3. botón atrás: cierra la ficha", (await page.getByRole("button", { name: "Cerrar ficha" }).count()) === 0 && (await android(page)).minimized === 0);
  await nav(page, "Stats");
  await page.waitForTimeout(300);
  await atras(page);
  ok("   desde Stats, vuelve a Hoy", (await page.getByText("¿Qué toca hoy?").count()) === 1 && (await android(page)).minimized === 0);
  await atras(page);
  ok("   desde Hoy, minimiza la app", (await android(page)).minimized === 1);

  await nav(page, "Stats");
  await page.waitForTimeout(300);
  await sw(page).click();
  await page.waitForTimeout(500);
  ok("4. apagarlos en Stats los cancela en Android", (await android(page)).pending.length === 0 && (await sw(page).getAttribute("aria-checked")) === "false");

  // permiso retirado desde los Ajustes de Android
  await sw(page).click();
  await interruptor(page, "true");
  ok("5. encendidos otra vez", (await sw(page).getAttribute("aria-checked")) === "true");
  await page.evaluate(() => { window.__android.permission = "denied"; });
  await page.reload();
  await page.waitForTimeout(700);
  await nav(page, "Stats");
  await interruptor(page, "false");
  ok("   si quitas el permiso en Ajustes, el interruptor no miente: apagado", (await sw(page).getAttribute("aria-checked")) === "false");
  ok("   sin errores (ni «.then() is not implemented»)", errors.length === 0);
  if (errors.length) console.log(errors);
  await ctx.close();
}

// ─── 7. que no se pierda ninguno (28 dic 2026: «no sé si realmente me salen todas») ───
{
  let next = { season_number: 2, episode_number: 4, air_date: "2026-12-18", name: "" };
  let season = [[4, "2026-12-18"], [5, "2026-12-25"], [6, "2027-01-01"], [7, "2027-01-01"], [8, "2027-03-01"]];
  let red = true;
  const { ctx, page, errors } = await open({ permission: "granted" });
  await ctx.route(/\/3\/tv\/95396(\/season\/2)?\?/, (r) => (!red ? r.abort() : r.fulfill({ json: /season/.test(r.request().url())
    ? { episodes: season.map(([episode_number, air_date]) => ({ episode_number, air_date })) }
    : { status: "Returning Series", seasons: [{ season_number: 1, episode_count: 9 }], next_episode_to_air: next } })));
  const suyos = async () => (await android(page)).pending.filter((n) => n.title === "Severance")
    .map((n) => `${new Date(n.schedule.at).toLocaleDateString("es")} ${n.body}`).sort().join(" | ");
  const espera = async (f) => { for (let i = 0; i < 40 && !f(await suyos()); i++) await page.waitForTimeout(150); return suyos(); };
  const hora = (t) => page.clock.setFixedTime(new Date(t));
  await page.evaluate(() => { localStorage.setItem("butaca:alerts:v1", "1"); localStorage.removeItem("butaca:airing:v1"); });
  await page.reload();
  let s = await espera((x) => x.includes("1/1/2027"));
  ok(`7. apunta el mes entero, no solo el siguiente: ${s}`, s === "1/1/2027 Hoy salen 2 capítulos, desde el T2·E6 | 18/12/2026 Hoy sale el T2·E4 | 25/12/2026 Hoy sale el T2·E5");

  await hora("2026-12-18T10:05:00");
  await page.reload();
  await page.waitForTimeout(3600);
  s = await suyos();
  ok("   abrir la app a las 10:05 no cancela el de hoy, que Android aún no ha enseñado", s.includes("18/12/2026") && s.includes("25/12/2026"));

  red = false;
  await hora("2026-12-20T12:00:00");
  await page.reload();
  await page.waitForTimeout(3600);
  s = await suyos();
  ok("   sin red, los que ya estaban apuntados se quedan; el del viernes, fuera", s === "1/1/2027 Hoy salen 2 capítulos, desde el T2·E6 | 25/12/2026 Hoy sale el T2·E5");

  red = true;
  next = { season_number: 2, episode_number: 5, air_date: "2026-12-26", name: "" };
  season = [[4, "2026-12-18"], [5, "2026-12-26"], [6, "2027-01-02"]];
  await hora("2026-12-22T12:00:00");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  s = await espera((x) => x.includes("26/12/2026"));
  ok("   volver a la app sin que se haya cerrado los pone al día (cambió la fecha)", s === "2/1/2027 Hoy sale el T2·E6 | 26/12/2026 Hoy sale el T2·E5");

  await hora("2026-12-26T10:05:00");
  await page.evaluate(() => { const l = JSON.parse(localStorage.getItem("butaca:lib:v1")); l.find((i) => i.title === "Severance").status = "dropped"; localStorage.setItem("butaca:lib:v1", JSON.stringify(l)); });
  await page.reload();
  s = await espera((x) => !x);
  ok("   si la abandonas, tampoco sale el de hoy", s === "");
  ok("   sin errores", errors.length === 0);
  await ctx.close();
}

// ─── 6. apagar mientras se consultan las fechas no deja avisos sueltos ───
{
  const { ctx, page } = await open({ permission: "granted" });
  await ctx.route(/\/3\/tv\/\d+/, async (r) => { await new Promise((res) => setTimeout(res, 1500)); r.fallback(); });
  await nav(page, "Stats");
  await page.waitForTimeout(300);
  await sw(page).click();
  await page.waitForTimeout(3000); // la consulta (2,5 s de espera) está a medias
  await sw(page).click();
  await page.waitForTimeout(2500);
  ok("6. encender y apagar enseguida: ningún aviso suelto", (await android(page)).pending.length === 0);
  await ctx.close();
}

// ─── 7. copia de seguridad por el puente real ───
{
  const { ctx, page, errors } = await open();
  await page.waitForTimeout(1500);
  const espejo = await page.evaluate(() => JSON.parse(window.__android.file("butaca-backup.json") || "null"));
  ok("7. la copia de seguridad se escribe (2 títulos)", espejo?.app === "butaca" && espejo.library.length === 2);
  await page.evaluate(() => localStorage.removeItem("butaca:lib:v1"));
  await page.reload();
  await page.waitForTimeout(900);
  ok("   y se recupera en un móvil «nuevo»", (await page.getByText(/Recuperada tu videoteca.*2 títulos/).count()) === 1);

  // compartir y exportar: archivo por Filesystem y menú de Android por Share
  await page.getByText("Severance").first().click();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: /Compartir tarjeta/ }).click();
  await page.waitForFunction(() => window.__android.shared, null, { timeout: 8000 }).catch(() => {}); // dibujarla tarda según la carga
  const tarjeta = await page.evaluate(() => window.__android.shared);
  ok("8. «Compartir tarjeta» abre el menú de Android con la imagen", /\.png/.test(JSON.stringify(tarjeta || "")));
  await atras(page);
  await nav(page, "Stats");
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: /Exportar/ }).click();
  await page.waitForTimeout(800);
  ok("   «Exportar» abre el menú con el JSON", /\.json/.test(JSON.stringify(await page.evaluate(() => window.__android.shared) || "")));
  ok("   sin errores", errors.length === 0);
  if (errors.length) console.log(errors);
  await ctx.close();
}

await browser.close();
console.log(fallos ? `\n${fallos} fallo(s)` : "\ntodo en verde");
process.exit(fallos ? 1 : 0);
