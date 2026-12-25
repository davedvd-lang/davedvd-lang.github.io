// Copia semanal en Google Drive (src/drive.js), por el puente real de Android.
//
// Motivo: el usuario instaló Butaca en su tablet, con su misma cuenta, y salió vacía —
// la copia de Android no llega a un dispositivo que ya estaba en uso. Aquí hay un Drive
// de mentira que comparten un «móvil» y una «tablet», y que valida lo que se le manda.
import { PAGE } from "./server.mjs";
import { chromium } from "playwright-core";
import { installAndroid } from "./android-bridge.mjs";
import { readFileSync } from "node:fs";

const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
let fallos = 0;
// las partes van a la vez (cada una con su Drive); sus líneas se imprimen seguidas
const parte = async (fn) => {
  const out = [];
  const ok = (label, cond) => { if (!cond) fallos++; out.push(`${cond ? "✓" : "✗ FALLO"} ${label}`); };
  try { await fn(ok); } catch (e) { fallos++; out.push(`✗ FALLO se paró: ${e.stack}`); }
  return out.join("\n");
};
const poster = { from: "#3b4863", to: "#0b0e16", emoji: "🎬" };
const HOY = new Date("2026-12-23T21:00:00");
const dias = (n) => new Date(HOY.getTime() + n * 864e5);
const LIB = [
  { id: 41, type: "series", title: "Severance", year: 2022, tmdbId: 95396, status: "watching", alerts: false, seasons: [{ eps: 9, watched: 2 }], addedAt: 5, poster },
  { id: 42, type: "movie", title: "Cañón & «Ñu» 🍿", year: 2020, status: "watched", rating: 5, note: "Con acentos", watchedAt: HOY.getTime() - 864e5, dated: true, addedAt: 4, poster },
  ...Array.from({ length: 10 }, (_, i) => ({ id: 50 + i, type: "movie", title: `Peli ${i + 1}`, year: 2000 + i, status: "watchlist", addedAt: 3, poster })),
];
const ACT = { "2026-12-21": 2, "2026-12-22": 4 };
const RECAP = { 2026: { movie: 42, series: 41, seen: true } };

// ─── el Drive de mentira ───
const nuevoDrive = () => ({
  files: new Map(), n: 0, log: [], fail: null, badTokens: new Set(),
  subidas() { return this.log.filter((l) => l.includes("/upload/")).length; },
});
async function routeDrive(ctx, drive) {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };
  await ctx.route(/www\.googleapis\.com/, async (r) => {
    const req = r.request();
    if (req.method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
    const send = (json, status = 200) => r.fulfill({ status, headers: cors, json });
    const u = new URL(req.url());
    drive.log.push(`${req.method()} ${u.pathname}`);
    if (drive.fail === "red") return r.abort();
    if (drive.fail === "lleno" && u.pathname.startsWith("/upload")) return send({ error: { errors: [{ reason: "storageQuotaExceeded" }] } }, 403);
    const token = (req.headers().authorization || "").replace("Bearer ", "");
    if (!/^llave-\d+$/.test(token) || drive.badTokens.has(token)) return send({ error: { code: 401 } }, 401);
    if (u.pathname === "/drive/v3/about") return send({ user: { emailAddress: "alguien@example.com" } });
    const id = u.pathname.split("/files/")[1];
    if (u.pathname.startsWith("/upload/drive/v3/files")) {
      // multipart/related de verdad: metadatos y contenido, separados por la marca
      const b = /boundary=(\S+)/.exec(req.headers()["content-type"])?.[1];
      const parts = req.postDataBuffer().toString("utf8").split(`--${b}`);
      const cuerpo = (p) => p.slice(p.indexOf("\r\n\r\n") + 4).replace(/\r\n$/, "");
      if (!b || parts.length !== 4 || parts[3].trim() !== "--") return send({ error: "multipart" }, 400);
      if (req.method() === "PATCH" && !drive.files.has(id)) return send({ error: { code: 404 } }, 404);
      const f = req.method() === "PATCH" ? drive.files.get(id) : { id: `f${++drive.n}`, trashed: false };
      Object.assign(f, JSON.parse(cuerpo(parts[1])), { content: cuerpo(parts[2]), modifiedTime: new Date(HOY.getTime() + drive.log.length).toISOString() });
      drive.files.set(f.id, f);
      return send({ id: f.id, trashed: f.trashed, size: String(Buffer.byteLength(f.content)) });
    }
    if (id) return drive.files.has(id) ? r.fulfill({ headers: cors, contentType: "application/json", body: drive.files.get(id).content }) : send({}, 404);
    if (!/trashed=false and appProperties has \{ key='butaca' and value='copia' \}/.test(u.searchParams.get("q"))) return send({ error: "q" }, 400);
    const files = [...drive.files.values()].filter((f) => !f.trashed && f.appProperties?.butaca === "copia")
      .sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime)).map(({ content, trashed, ...f }) => f);
    return send({ files });
  });
}
async function dispositivo(drive, device, { lib = null, tour = true, lista = true, vp = { width: 390, height: 844 } } = {}) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: true });
  await installAndroid(ctx, { device });
  if (lista) await ctx.addInitScript(() => { window.__BUTACA_DRIVE_TEST__ = true; }); // ver READY en drive.js
  await ctx.route(/(themoviedb|tvmaze|itunes\.apple|image\.tmdb)/, (r) => r.abort());
  await routeDrive(ctx, drive);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.dialogs = [];
  page.on("dialog", (d) => { page.dialogs.push(d.message()); d.accept(); });
  await page.clock.setFixedTime(HOY);
  await page.goto(PAGE);
  await page.getByRole("button", { name: /Entrar a la sala/ }).waitFor();
  await page.waitForTimeout(200);
  if (lib) {
    await page.evaluate(([lib, act, recap, tour]) => {
      localStorage.setItem("butaca:lib:v1", JSON.stringify(lib));
      localStorage.setItem("butaca:activity:v1", JSON.stringify(act));
      localStorage.setItem("butaca:recap:v1", JSON.stringify(recap));
      localStorage.setItem("butaca:welcome:v1", "1");
      if (tour) localStorage.setItem("butaca:tour:v1", "1"); // la guía tiene su test (smoke35)
    }, [lib, ACT, RECAP, tour]);
    await page.reload();
    await page.waitForTimeout(500);
  }
  return { ctx, page, errors };
}
const st = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("butaca:drive:v1") || "{}"));
const ls = (page, k) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), k);
const nav = async (page, name) => { await page.getByRole("button", { name, exact: true }).click(); await page.waitForTimeout(250); };
const sw = (page) => page.getByRole("switch", { name: "Copia semanal en Google Drive" });
const estado = (page) => page.getByTestId("drive-status").innerText().catch(() => "");
/** Abre la app otro día (fecha fija) y espera a la comprobación de los 5 s. */
const abrir = async (page, cuando) => { await page.clock.setFixedTime(cuando); await page.reload(); await page.waitForTimeout(5700); };
/** Un móvil con sus 12 títulos y la copia ya activada desde Stats. */
async function movilActivado(drive) {
  const m = await dispositivo(drive, "Móvil de prueba", { lib: LIB });
  await nav(m.page, "Stats");
  await sw(m.page).click();
  await m.page.waitForTimeout(600);
  return m;
}

const activar = parte(async (ok) => {
  const drive = nuevoDrive();
  const { ctx, page, errors } = await dispositivo(drive, "Móvil de prueba", { lib: LIB });
  // ─── 1. invitación en Hoy; decir que no a Google no deja nada a medias ───
  ok("1. Hoy invita a activar la copia", (await page.getByText("Que no se pierda tu videoteca").count()) === 1);
  await page.evaluate(() => { window.__android.driveAnswer = "cancelled"; });
  await page.getByRole("button", { name: "Activar", exact: true }).click();
  await page.waitForTimeout(400);
  ok("   si dices que no en la ventana de Google: apagada, sin subir nada", !(await st(page)).on && drive.subidas() === 0);
  ok("   te lo dice, y la invitación sigue ahí", (await page.getByText(/No se dio permiso/).count()) === 1 && (await page.getByText("Que no se pierda tu videoteca").count()) === 1);

  // ─── 2. activar: pide permiso una vez y guarda la primera ───
  await page.evaluate(() => { window.__android.driveAnswer = "granted"; });
  await page.getByRole("button", { name: "Activar", exact: true }).click();
  await page.waitForTimeout(600);
  const f = [...drive.files.values()][0];
  const c = f && JSON.parse(f.content);
  ok("2. al activarla se guarda la primera copia", drive.files.size === 1 && c.app === "butaca" && c.library.length === 12);
  ok(`   con un nombre que se entiende: «${f?.name}»`, f?.name === "Butaca · copia de Móvil de prueba.json");
  ok("   con notas, acentos, campanas, racha y lo elegido en «Tu año»",
    c?.library[1].title === "Cañón & «Ñu» 🍿" && c.library[1].rating === 5 && c.library[1].note === "Con acentos" && c.library[0].alerts === false
    && JSON.stringify(c.activity) === JSON.stringify(ACT) && c.recap[2026].movie === 42);
  ok("   sin claves ni cachés dentro", !/tmdb-key|posters|extras|token|llave/i.test(f?.content || "llave"));
  ok("   la invitación desaparece", (await page.getByText("Que no se pierda tu videoteca").count()) === 0);
  await nav(page, "Stats");
  ok(`   Stats: «${(await estado(page)).replace(/\n/g, " ")}»`, /Guardada hoy a las 21:00 · 12 títulos/.test(await estado(page)) && /alguien@example\.com/.test(await estado(page)));

  // ─── 3. una por semana, sola y sin preguntar ───
  await abrir(page, dias(3));
  ok("3. a los 3 días no toca", drive.subidas() === 1);
  await abrir(page, dias(8));
  ok("   a los 8, se guarda sola", drive.subidas() === 2 && (await st(page)).lastAt === dias(8).getTime());
  ok("   en el mismo archivo y sin volver a preguntar", drive.files.size === 1 && (await page.evaluate(() => window.__android.driveAsked)) === 0);

  // ─── 4. la llave caducada se renueva sola ───
  drive.badTokens.add("llave-1");
  await abrir(page, dias(16));
  ok("4. con la llave caducada, la renueva y guarda", (await st(page)).lastAt === dias(16).getTime() && !(await st(page)).error);
  ok("   sin errores de JS", errors.length === 0);
  await ctx.close();
});

const fallosRed = parte(async (ok) => {
  const drive = nuevoDrive();
  const { ctx, page, errors } = await movilActivado(drive);
  // ─── 5. sin red: no molesta; si dura demasiado, avisa ───
  drive.fail = "red";
  await abrir(page, dias(8));
  ok("5. sin conexión: se apunta y no pierde la fecha de la buena", (await st(page)).error === "network" && (await st(page)).lastAt === HOY.getTime());
  ok("   a los 8 días aún no alarma en Hoy", (await page.getByText(/no se está guardando/).count()) === 0);
  const antes = drive.log.length;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForTimeout(400);
  ok("   ni insiste cada vez que vuelves a la app", drive.log.length === antes);
  await page.evaluate(() => localStorage.removeItem("butaca:tour:v1")); // con la guía pendiente, este aviso manda
  await abrir(page, dias(12));
  ok("   a los 12, Hoy avisa", (await page.getByText("⚠️ Tu copia en Drive no se está guardando").count()) === 1);
  drive.fail = null;
  await page.getByText("⚠️ Tu copia en Drive no se está guardando").click();
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "Guardar ahora" }).click();
  await page.waitForTimeout(500);
  ok("   «Guardar ahora» lo arregla", /Guardada hoy/.test(await estado(page)) && !(await st(page)).error);

  // ─── 6. Drive lleno y permiso retirado se explican ───
  drive.fail = "lleno";
  await page.getByRole("button", { name: "Guardar ahora" }).click();
  await page.waitForTimeout(500);
  ok("6. Drive lleno: lo dice y enseña la última buena", /Drive está lleno/.test(await estado(page)) && /Última copia: hoy/.test(await estado(page)));
  drive.fail = null;
  await page.evaluate(() => { window.__android.drive = "prompt"; });
  await abrir(page, dias(20));
  ok("   permiso retirado: no abre ventanas solo", (await page.evaluate(() => window.__android.driveAsked)) === 0 && (await st(page)).error === "consent");
  await nav(page, "Stats");
  await page.getByRole("button", { name: "Guardar ahora" }).click();
  await page.waitForTimeout(500);
  ok("   y al tocar «Guardar ahora» lo pide y guarda", (await page.evaluate(() => window.__android.driveAsked)) === 1 && !(await st(page)).error);

  ok("   sin errores de JS", errors.length === 0);
  await ctx.close();
});

const noPisar = parte(async (ok) => {
  // ─── 7. la copia buena no se pisa ───
  const drive = nuevoDrive();
  const { ctx, page, errors } = await movilActivado(drive);
  const id0 = (await st(page)).fileId;
  drive.files.get(id0).trashed = true;
  await page.getByRole("button", { name: "Guardar ahora" }).click();
  await page.waitForTimeout(500);
  const id1 = (await st(page)).fileId;
  ok("7. archivo en la papelera: crea otro", id1 !== id0 && !drive.files.get(id1).trashed);
  drive.files.delete(id0);
  drive.files.delete(id1);
  await page.getByRole("button", { name: "Guardar ahora" }).click();
  await page.waitForTimeout(500);
  const id2 = (await st(page)).fileId;
  ok("   archivo borrado del todo: crea otro", id2 !== id1 && drive.files.size === 1);
  await page.evaluate((lib) => localStorage.setItem("butaca:lib:v1", JSON.stringify(lib.slice(0, 3))), LIB);
  await abrir(page, dias(8));
  const id3 = (await st(page)).fileId;
  ok("   si de golpe quedan 3 de 12: archivo aparte, y el de 12 se conserva",
    id3 !== id2 && JSON.parse(drive.files.get(id2).content).library.length === 12 && JSON.parse(drive.files.get(id3).content).library.length === 3);
  await nav(page, "Stats");
  await page.getByRole("button", { name: /Borrar toda la videoteca/ }).click();
  await page.waitForTimeout(400);
  const n = drive.subidas();
  await page.getByRole("button", { name: "Guardar ahora" }).click();
  await page.waitForTimeout(300);
  await abrir(page, dias(16));
  ok("   una videoteca vacía no se sube nunca", (await ls(page, "butaca:lib:v1")).length === 0 && drive.subidas() === n && drive.files.size === 2);
  ok("   sin errores de JS", errors.length === 0);
  if (errors.length) console.log(errors);
  await ctx.close();
});

// ─── 8. la tablet del usuario: ya en uso, Butaca recién instalada ───
const tablet = parte(async (ok) => {
  const drive = nuevoDrive();
  const movil = await movilActivado(drive);
  await movil.ctx.close();
  const { ctx, page, errors } = await dispositivo(drive, "Tablet", { vp: { width: 800, height: 1200 } });
  await page.getByRole("button", { name: /Recupera tu copia/ }).click();
  await page.waitForTimeout(500);
  const fila = page.getByRole("button", { name: /Móvil de prueba/ });
  ok(`8. la bienvenida ofrece recuperar, y encuentra la del móvil: «${(await fila.innerText().catch(() => "—")).replace(/\n+/g, " ")}»`, /12 títulos/.test(await fila.innerText().catch(() => "")));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/tablet.png` });
  await fila.click();
  await page.waitForTimeout(700);
  const lib = await ls(page, "butaca:lib:v1");
  ok("   vuelven los 12 títulos, con sus notas", lib?.length === 12 && lib.find((i) => i.title.startsWith("Cañón"))?.rating === 5);
  ok("   la racha", JSON.stringify(await ls(page, "butaca:activity:v1")) === JSON.stringify(ACT));
  const recap = (await ls(page, "butaca:recap:v1"))?.[2026];
  ok("   y la peli y la serie del año, apuntando a las suyas", lib?.find((i) => i.id === recap?.movie)?.title.startsWith("Cañón") && lib.find((i) => i.id === recap?.series)?.title === "Severance");
  ok("   se queda en Hoy, sin bienvenida ni primeros pasos", (await page.getByText("¿Qué toca hoy?").count()) === 1 && (await page.getByRole("dialog").count()) === 0);
  ok("   y lo celebra", (await page.getByText(/Recuperada tu videoteca: 12 títulos/).count()) === 1);
  const movilFile = [...drive.files.values()][0];
  const copiaMovil = movilFile.content;
  await abrir(page, dias(1));
  ok("9. la tablet guarda la SUYA, sin tocar la del móvil", drive.files.size === 2 && movilFile.content === copiaMovil && [...drive.files.values()].some((f) => f.name === "Butaca · copia de Tablet.json"));

  // recuperar encima de algo pregunta antes; el «atrás» cierra
  await nav(page, "Stats");
  await page.getByRole("button", { name: "Recuperar una copia" }).click();
  await page.waitForTimeout(400);
  ok("   se ven las dos copias", (await page.getByRole("button", { name: /12 títulos/ }).count()) === 2);
  await page.getByRole("button", { name: /Móvil de prueba/ }).click();
  await page.waitForTimeout(500);
  ok(`   con títulos en el dispositivo, pregunta: «${page.dialogs.at(-1)}»`, /Ahora tienes 12 títulos.*¿Cambiarlos por los 12/.test(page.dialogs.at(-1) || ""));
  await nav(page, "Stats");
  await page.getByRole("button", { name: "Recuperar una copia" }).click();
  await page.waitForTimeout(400);
  await page.evaluate(() => window.__android.back());
  await page.waitForTimeout(400);
  ok("   el botón «atrás» la cierra", (await page.getByRole("dialog").count()) === 0);
  if (process.env.SHOTS) {
    await page.setViewportSize({ width: 390, height: 1000 });
    await sw(page).scrollIntoViewIfNeeded(); await page.mouse.wheel(0, 500); await page.waitForTimeout(300);
    await page.screenshot({ path: `${process.env.SHOTS}/stats.png` });
  }
  await sw(page).click();
  await page.waitForTimeout(300);
  const n = drive.subidas();
  await abrir(page, dias(20));
  ok("10. apagada, no sube nada (y la de Drive se queda)", drive.subidas() === n && drive.files.size === 2);
  ok("   sin errores de JS", errors.length === 0);
  if (errors.length) console.log(errors);
  await ctx.close();
});

// ─── 11. sin copias, copia ilegible y versión sin dar de alta ───
const raros = parte(async (ok) => {
  const drive = nuevoDrive();
  const { ctx, page } = await dispositivo(drive, "Nuevo");
  await page.getByRole("button", { name: /Recupera tu copia/ }).click();
  await page.waitForTimeout(500);
  ok("11. cuenta sin copias: explica qué hacer en el otro móvil", (await page.getByText("No hay copias en esta cuenta").count()) === 1);
  drive.files.set("mala", { id: "mala", name: "Butaca · copia de Roto.json", modifiedTime: HOY.toISOString(), trashed: false, appProperties: { butaca: "copia", count: "9" }, content: "{\"library\":[]}" });
  await page.getByRole("button", { name: "Buscar otra vez" }).click();
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: /Roto/ }).click();
  await page.waitForTimeout(400);
  ok("   una copia estropeada avisa y no toca nada", (await page.getByRole("button", { name: "Reintentar" }).count()) === 1 && (await ls(page, "butaca:lib:v1"))?.length === 0);
  await page.evaluate(() => { window.__android.drive = "config"; });
  await page.getByRole("button", { name: "Reintentar" }).click();
  await page.waitForTimeout(400);
  ok("   app sin dar de alta en Google: lo dice, sin colgarse", (await page.getByText(/no está disponible en esta versión/).count()) === 1);
  await ctx.close();

  // mientras no esté lista (READY en drive.js), la app no la enseña en ningún sitio
  const oculta = await dispositivo(nuevoDrive(), "Móvil", { lib: LIB, lista: /const READY = true/.test(readFileSync("src/drive.js", "utf8")) });
  if (!/const READY = true/.test(readFileSync("src/drive.js", "utf8"))) {
    const hoy = await oculta.page.locator("main").innerText();
    await nav(oculta.page, "Stats");
    ok("   aún apagada: ni invitación, ni interruptor", !/Que no se pierda/.test(hoy) && (await sw(oculta.page).count()) === 0 && (await oculta.page.getByText(/Exportar en el viejo e Importar en el nuevo/).count()) === 1);
  }
  await oculta.ctx.close();

  // ─── 12. en la web no aparece nada de esto ───
  await enLaWeb(ok);
});
async function enLaWeb(ok) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/(themoviedb|tvmaze|itunes\.apple|image\.tmdb)/, (r) => r.abort());
  const page = await ctx.newPage();
  await page.goto(PAGE + "?demo");
  await page.waitForTimeout(600);
  await nav(page, "Stats");
  ok("12. en la web, ni rastro de Drive", (await page.getByText(/Google Drive/).count()) === 0);
  await ctx.close();
}

for (const p of [activar, fallosRed, noPisar, tablet, raros]) console.log(await p);
await browser.close();
console.log(fallos ? `\n${fallos} fallo(s)` : "\ntodo en verde");
process.exit(fallos ? 1 : 0);
