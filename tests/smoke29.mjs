// Avisos de capítulos (Android): «Severance — Hoy sale el T2·E4».
//
// El usuario: «que nos mande una pequeña notificación si una serie que estás viendo
// tiene un capítulo que llega». Notificaciones LOCALES programadas a las 10:00 del día
// de emisión (sin servidor). Aquí, un plugin simulado (window.__BUTACA_NOTIFY_TEST__)
// recoge lo que se programaría en Android. Hoy = jue 17 dic 2026, 12:00.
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

const ep = (s, e, air, name) => ({ season_number: s, episode_number: e, air_date: air, name });
const TV = {
  95396: { status: "Returning Series", last_episode_to_air: ep(2, 3, "2026-12-11"), next_episode_to_air: ep(2, 4, "2026-12-18", "Woe's Hollow") },
  67070: { status: "Returning Series", next_episode_to_air: ep(3, 1, "2027-01-05", "Episodio 1") },  // vista → vuelve
  70523: { status: "Ended", last_episode_to_air: ep(3, 8, "2020-06-27") },                          // terminada
  3001: { status: "Returning Series", next_episode_to_air: ep(1, 2, "2026-12-20") },                 // por ver, E2: no
  3002: { status: "In Production", next_episode_to_air: ep(1, 1, "2026-12-22") },                    // por ver, estreno: sí
  3003: { status: "Returning Series", next_episode_to_air: ep(1, 5, "2026-12-19") },                 // abandonada: no
  3004: { status: "Returning Series", next_episode_to_air: ep(2, 1, "2026-12-23") },                 // en pausa, vuelve
  3005: { status: "Returning Series", next_episode_to_air: ep(1, 6, "2026-12-17") },                 // hoy, ya pasadas las 10
};
const poster = { from: "#3b4863", to: "#0b0e16", emoji: "📺" };
const serie = (id, title, tmdbId, status) => ({ id, type: "series", title, year: 2020, tmdbId, status, genre: "Drama", seasons: [{ eps: 9, watched: status === "watched" ? 9 : 2 }], addedAt: Date.now() - id, poster });
const LIB = [
  serie(1, "Severance", 95396, "watching"), serie(2, "Fleabag", 67070, "watched"), serie(3, "Dark", 70523, "watched"),
  serie(4, "Lista", 3001, "watchlist"), serie(5, "Estreno", 3002, "watchlist"), serie(6, "Abandonada", 3003, "dropped"),
  serie(7, "Pausada", 3004, "paused"), serie(8, "Hoy Tarde", 3005, "watching"),
];

async function newCtx({ grant = true, hook = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await ctx.addInitScript(() => { if (!localStorage.getItem("butaca:tmdb-key")) localStorage.setItem("butaca:tmdb-key", "k"); });
  if (hook) {
    await ctx.addInitScript((grant) => {
      window.__BUTACA_NOTIFY_TEST__ = {
        perm: "prompt", pending: [], calls: [], channel: null, listener: null,
        async checkPermissions() { this.calls.push("check"); return { display: this.perm }; },
        async requestPermissions() { this.calls.push("request"); this.perm = grant ? "granted" : "denied"; return { display: this.perm }; },
        async createChannel(c) { this.channel = c; },
        async getPending() { return { notifications: this.pending.map((n) => ({ id: n.id, extra: n.extra })) }; },
        async cancel({ notifications }) { const ids = new Set(notifications.map((n) => n.id)); this.pending = this.pending.filter((n) => !ids.has(n.id)); this.calls.push("cancel"); },
        async schedule({ notifications }) { this.pending.push(...notifications); this.calls.push("schedule"); },
        async addListener(ev, fn) { if (ev === "localNotificationActionPerformed") this.listener = fn; return { remove() {} }; },
      };
    }, grant);
  }
  await ctx.route(/api\.themoviedb\.org\/3\/tv\/\d+(\?|$)/, (r) => {
    const id = Number(new URL(r.request().url()).pathname.split("/").pop());
    r.fulfill({ json: { genres: [{ name: "Drama" }], seasons: [{ season_number: 1, episode_count: 9 }], ...(TV[id] || {}) } });
  });
  await ctx.route(/api\.themoviedb\.org\/3\/(discover|trending|search|movie)/, (r) => r.fulfill({ json: { results: [] } }));
  await ctx.route("**/image.tmdb.org/**", (r) => r.fulfill({ contentType: "image/png", body: PNG }));
  await ctx.route(/(tvmaze|itunes\.apple)/, (r) => r.abort());
  return ctx;
}
async function open(ctx) {
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date("2026-12-17T12:00:00"));
  await page.goto(FILE_URL);
  // espera a que la app haya arrancado (vacía): si se escribe mientras monta, su primer
  // guardado —la videoteca vacía— pisa los datos de prueba
  await page.getByRole("button", { name: /Entrar a la sala/ }).waitFor();
  await page.waitForTimeout(200);
  await page.evaluate((lib) => { localStorage.setItem("butaca:lib:v1", JSON.stringify(lib)); localStorage.setItem("butaca:welcome:v1", "1"); }, LIB);
  await page.reload();
  await page.waitForTimeout(600);
  return page;
}
const fake = (page) => page.evaluate(() => {
  const f = window.__BUTACA_NOTIFY_TEST__;
  return {
    calls: f.calls, channel: f.channel,
    pending: f.pending.map((n) => ({ id: n.id, title: n.title, body: n.body, at: n.schedule.at.toString(), channelId: n.channelId, tmdbId: n.extra?.tmdbId })),
  };
});

// ─── 1. apagados por defecto; se activan desde Novedades ───
const ctx = await newCtx();
const page = await open(ctx);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.waitForTimeout(3000);
let f = await fake(page);
ok("1. por defecto, apagados: ni se pide permiso ni se programa nada", !f.calls.includes("request") && !f.calls.includes("schedule"));
await page.getByRole("button", { name: "Abrir Novedades" }).click();
await page.waitForTimeout(600);
ok("   Novedades ofrece «¿Te aviso cuando salgan?»", (await page.getByText("¿Te aviso cuando salgan?").count()) === 1);
await page.getByText("¿Te aviso cuando salgan?").click();
await page.waitForTimeout(400);
ok("   pide permiso a Android", (await fake(page)).calls.includes("request"));
ok("   y lo confirma", (await page.getByText(/Te avisaré el día que salga un capítulo/).count()) === 1);
ok("   la tarjeta desaparece (ya están activados)", (await page.getByText("¿Te aviso cuando salgan?").count()) === 0);
await page.waitForTimeout(3200);
f = await fake(page);
const by = (t) => f.pending.find((n) => n.title === t);
ok(`   programados ${f.pending.length}: ${f.pending.map((n) => n.title).join(", ")}`, f.pending.length === 4);
ok("   Severance: «Hoy sale el T2·E4: «Woe's Hollow»» el vie 18 a las 10:00", by("Severance")?.body === "Hoy sale el T2·E4: «Woe's Hollow»" && /Fri Dec 18 2026 10:00:00/.test(by("Severance")?.at));
ok("   Fleabag (ya vista) vuelve: «Vuelve con la temporada 3: hoy sale el T3·E1» (sin «Episodio 1»)", by("Fleabag")?.body === "Vuelve con la temporada 3: hoy sale el T3·E1" && /Jan 05 2027 10:00/.test(by("Fleabag")?.at));
ok("   «Estreno» (por ver): «Hoy se estrena (T1·E1)»", by("Estreno")?.body === "Hoy se estrena (T1·E1)");
ok("   «Pausada»: vuelve con la temporada 2", /Vuelve con la temporada 2/.test(by("Pausada")?.body || ""));
ok("   nada de: capítulo ya emitido, terminada, E2 de una por ver, abandonada, ni lo de hoy pasadas las 10", !["Dark", "Lista", "Abandonada", "Hoy Tarde"].some((t) => by(t)) && !f.pending.some((n) => n.body.includes("T2·E3")));
ok("   en su canal «Capítulos nuevos»", f.channel?.name === "Capítulos nuevos" && f.pending.every((n) => n.channelId === "capitulos"));
const campana = (t, n = 0) => page.getByRole("switch", { name: `Avisos de ${t}`, exact: true }).nth(n).getAttribute("aria-checked");
ok("   campanas encendidas donde se avisa: Severance, Fleabag, Estreno, Pausada", (await Promise.all(["Severance", "Fleabag", "Estreno", "Pausada"].map((t) => campana(t)))).every((v) => v === "true"));
ok("   y apagada donde no: «Lista» (por ver, capítulo 2)", (await campana("Lista")) === "false");
await page.screenshot({ path: "shot29-campanas.png" });
await page.evaluate(() => history.back());
await page.waitForTimeout(400);

// ─── 2. abandonar una serie: se reprograma sin duplicados ni avisos viejos ───
await page.getByRole("navigation").getByRole("button", { name: "Series" }).click();
await page.waitForTimeout(300);
await page.getByRole("button", { name: /^En pausa/ }).click();
await page.waitForTimeout(300);
await page.getByText("Pausada", { exact: true }).first().click();
await page.waitForTimeout(500);
await page.getByRole("dialog").getByRole("button", { name: /^Abandonada$/ }).click();
await page.waitForTimeout(400);
await page.getByRole("button", { name: "Cerrar ficha" }).click().catch(() => {});
await page.waitForTimeout(3200);
f = await fake(page);
ok(`2. tras abandonar «Pausada»: ${f.pending.length} avisos, sin el suyo`, f.pending.length === 3 && !by("Pausada"));
ok("   sin duplicados", new Set(f.pending.map((n) => n.id)).size === f.pending.length);

// ─── 3. tocar el aviso abre la ficha de la serie ───
await page.evaluate(() => window.__BUTACA_NOTIFY_TEST__.listener({ notification: { extra: { butaca: true, tmdbId: 95396 } } }));
await page.waitForTimeout(500);
ok("3. tocar el aviso de Severance abre su ficha", (await page.getByRole("button", { name: "Cerrar ficha" }).count()) === 1 && (await page.getByRole("dialog").getByText("Severance").count()) > 0);
await page.getByRole("button", { name: "Cerrar ficha" }).click();
await page.waitForTimeout(300);

// ─── 4. desactivar desde Stats ───
await page.getByRole("navigation").getByRole("button", { name: "Stats" }).click();
await page.waitForTimeout(300);
const sw = page.getByRole("switch", { name: "Avisos de capítulos" });
ok("4. Stats: interruptor «Avisos de capítulos» encendido", (await sw.getAttribute("aria-checked")) === "true");
await page.screenshot({ path: "shot29-stats.png" });
await sw.click();
await page.waitForTimeout(400);
f = await fake(page);
ok("   al apagarlo se cancelan todos", f.pending.length === 0 && (await sw.getAttribute("aria-checked")) === "false");
ok("   sin errores de JS", errors.length === 0);
if (errors.length) console.log(errors);
await ctx.close();

// ─── 5. permiso denegado ───
{
  const c = await newCtx({ grant: false });
  const p = await open(c);
  await p.getByRole("navigation").getByRole("button", { name: "Stats" }).click();
  await p.waitForTimeout(300);
  await p.getByRole("switch", { name: "Avisos de capítulos" }).click();
  await p.waitForTimeout(400);
  ok("5. sin permiso: lo explica (Ajustes → Apps → Butaca → Notificaciones)", (await p.getByText(/Sin permiso para avisarte/).count()) === 1);
  ok("   y el interruptor sigue apagado", (await p.getByRole("switch", { name: "Avisos de capítulos" }).getAttribute("aria-checked")) === "false");
  await p.waitForTimeout(3000);
  ok("   sin programar nada", !(await fake(p)).calls.includes("schedule"));
  await c.close();
}

// ─── 6. en la web (sin app nativa) no aparece ───
{
  const c = await newCtx({ hook: false });
  const p = await open(c);
  await p.getByRole("navigation").getByRole("button", { name: "Stats" }).click();
  await p.waitForTimeout(300);
  ok("6. en la web no hay interruptor de avisos", (await p.getByRole("switch", { name: "Avisos de capítulos" }).count()) === 0);
  await p.getByRole("navigation").getByRole("button", { name: "Hoy" }).click();
  await p.getByRole("button", { name: "Abrir Novedades" }).click();
  await p.waitForTimeout(500);
  ok("   ni tarjeta en Novedades", (await p.getByText("¿Te aviso cuando salgan?").count()) === 0);
  await c.close();
}

await browser.close();
console.log(fallos ? `\n${fallos} fallo(s)` : "\ntodo en verde");
process.exit(fallos ? 1 : 0);
