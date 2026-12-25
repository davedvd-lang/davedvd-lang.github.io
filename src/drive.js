// Copia semanal en el Google Drive del usuario (Android).
//
// Por qué existe: la copia de Android (backup.js) solo vuelve si se elige al configurar
// un móvil nuevo; en una tablet que ya estaba en uso, el usuario instaló Butaca y salió
// vacía. Esta sirve en cualquier dispositivo, y el archivo se ve en su Drive.
//
// Cómo funciona:
//   - El permiso lo da Android (GoogleDrivePlugin.java) y es `drive.file`: Butaca solo ve
//     los archivos que crea ella. No hay servidor nuestro: del móvil a su Drive.
//   - Al abrir la app o volver a ella, si ha pasado una semana, guarda. Sin tareas en
//     segundo plano: la videoteca solo cambia cuando la app está abierta.
//   - Cada dispositivo tiene SU archivo: el móvil y la tablet no se pisan la copia.
//   - Una videoteca vacía nunca se sube, y si de golpe queda menos de la mitad (un
//     borrado, una importación equivocada) se crea otro archivo y el bueno se conserva.
//   - Si algo falla se apunta y se enseña (Stats y Hoy): una copia que falla en silencio
//     es peor que no tenerla.
import { isNative } from "./native.js";

const KEY = "butaca:drive:v1"; // { on, id, fileId, lastAt, lastCount, device, email, error, triedAt }
const FILES = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const ABOUT = "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)";
const DAY = 24 * 3600e3;
const EVERY = 7 * DAY;     // una copia por semana
const RETRY = 3600e3;      // si falló, no insistir antes de una hora
const LATE = 10 * DAY;     // sin copia desde hace tanto: avisar en Hoy
const TIMEOUT = 25e3;

/** Necesita el alta de la app en Google Cloud (ANDROID.md, «Copia semanal en Google
    Drive»). En false, la copia no se enseña en ningún sitio. Si se apaga, quitar también
    el apartado de Drive de privacy.html. */
const READY = true;

/** Solo en la app de Android que lleva el plugin (no en la web). */
export const driveSupported = () =>
  (READY || window.__BUTACA_DRIVE_TEST__ === true) && isNative() && !!window.Capacitor?.PluginHeaders?.some((p) => p.name === "GoogleDrive");

function read() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
const listeners = new Set();
function write(patch) {
  const next = { ...read(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* nada */ }
  listeners.forEach((fn) => fn(next));
  return next;
}
export const driveState = read;
/** Avisa en cada cambio. Devuelve la función para darse de baja. */
export function onDriveState(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** ¿Lleva demasiado sin guardarse? (activada, pero falla o falta el permiso) */
export function driveLate(st = read(), now = Date.now()) {
  return !!st.on && !!st.error && now - (st.lastAt || st.onAt || now) > LATE;
}

/** Error con `code`: consent | cancelled | network | config | full | gone | error */
class DriveError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

// OJO: devuelve { gd }, nunca el plugin suelto (ver el aviso en alerts.js).
let registered = null;
async function plugin() {
  if (!registered) {
    const { registerPlugin } = await import("@capacitor/core");
    registered = { gd: registerPlugin("GoogleDrive") };
  }
  return registered;
}

async function getToken(interactive) {
  const { gd } = await plugin();
  let r;
  try { r = await gd.authorize({ interactive }); }
  catch (e) { throw new DriveError(["cancelled", "network", "config"].includes(e?.code) ? e.code : "error", e?.message); }
  if (!r?.token) throw new DriveError("consent");
  if (r.device) write({ device: r.device });
  return r.token;
}

async function call(token, url, opts = {}) {
  const ctl = new AbortController();
  // una videoteca grande son megas: con mala cobertura (25 KB/s) no caben en 25 s
  const size = opts.body?.length || (/alt=media/.test(url) ? 3e6 : 0);
  const t = setTimeout(() => ctl.abort(), TIMEOUT + size / 25);
  try {
    let r;
    try {
      r = await fetch(url, { ...opts, signal: ctl.signal, headers: { Authorization: `Bearer ${token}`, ...opts.headers } });
    } catch { throw new DriveError("network"); }
    if (!r.ok) {
      const why = await r.text().catch(() => "");
      if (r.status === 401) throw new DriveError("token");
      if (r.status === 404) throw new DriveError("gone");
      if (/storageQuotaExceeded/.test(why)) throw new DriveError("full");
      if (/accessNotConfigured|SERVICE_DISABLED/.test(why)) throw new DriveError("config");
      if (/insufficient|ACCESS_TOKEN_SCOPE/i.test(why)) throw new DriveError("consent");
      throw new DriveError(r.status >= 500 || r.status === 429 ? "network" : "error", `HTTP ${r.status}`);
    }
    try { return await r.json(); } catch { throw new DriveError("network"); }
  } finally { clearTimeout(t); }
}

/** Pide la llave y hace `job(token)`; si Google la rechaza, la renueva una vez. */
async function withToken(interactive, job) {
  const token = await getToken(interactive);
  try { return await job(token); }
  catch (e) {
    if (e.code !== "token") throw e;
    const { gd } = await plugin();
    try { await gd.clearToken({ token }); } catch { /* da igual */ }
    try { return await job(await getToken(interactive)); }
    catch (e2) { throw e2.code === "token" ? new DriveError("consent") : e2; }
  }
}

/** Sube la copia: actualiza `fileId`, o crea un archivo nuevo si es null. */
async function upload(token, fileId, meta, data) {
  const b = `butaca-${Math.random().toString(36).slice(2)}`;
  const body = [
    `--${b}`, "Content-Type: application/json; charset=UTF-8", "", JSON.stringify(meta),
    `--${b}`, "Content-Type: application/json", "", data,
    `--${b}--`, "",
  ].join("\r\n");
  const file = await call(token, `${UPLOAD}${fileId ? `/${encodeURIComponent(fileId)}` : ""}?uploadType=multipart&fields=id,trashed,size`, {
    method: fileId ? "PATCH" : "POST",
    headers: { "Content-Type": `multipart/related; boundary=${b}` },
    body,
  });
  if (!file?.id) throw new DriveError("error", "sin id");
  // ¿llegó entera? Drive dice cuánto ocupa lo que ha guardado
  if (file.size && Number(file.size) !== new TextEncoder().encode(data).length) throw new DriveError("network", "copia incompleta");
  return file;
}

let running = null;

/**
 * Guarda ahora. `snapshot`: { library, activity, recap }.
 * Nunca lanza: devuelve { ok, code } y deja el resultado en driveState().
 */
export function saveToDrive(snapshot, { interactive = false } = {}) {
  if (running) return running;
  running = (async () => {
    const count = snapshot.library?.length || 0;
    if (!count) return { ok: false, code: "empty" };
    try {
      await withToken(interactive, async (token) => {
        const st = read();
        const id = st.id || Math.random().toString(36).slice(2, 10);
        const at = Date.now();
        const data = JSON.stringify({ app: "butaca", version: 1, savedAt: new Date(at).toISOString(), ...snapshot });
        const meta = {
          name: `Butaca · copia de ${st.device || "mi móvil"}.json`,
          mimeType: "application/json",
          appProperties: { butaca: "copia", device: id, count: String(count) },
        };
        // menos de la mitad que la última vez: a otro archivo, y el anterior se queda
        let fileId = st.fileId && count * 2 >= (st.lastCount || 0) ? st.fileId : null;
        let file = null;
        if (fileId) {
          try { file = await upload(token, fileId, meta, data); }
          catch (e) { if (e.code !== "gone") throw e; }
          // en la papelera Drive también la actualiza… y a los 30 días la borra
          if (file?.trashed) file = null;
        }
        if (!file) file = await upload(token, null, meta, data);
        write({ id, fileId: file.id, lastAt: at, lastCount: count, error: null });
        if (!st.email) {
          const who = await call(token, ABOUT).catch(() => null);
          if (who?.user?.emailAddress) write({ email: who.user.emailAddress });
        }
      });
      return { ok: true };
    } catch (e) {
      const code = e?.code || "error";
      write({ error: code, triedAt: Date.now() });
      return { ok: false, code };
    }
  })().finally(() => { running = null; });
  return running;
}

/** Activa la copia semanal: pide permiso y guarda la primera. */
export async function enableDrive(snapshot) {
  write({ on: true, onAt: Date.now(), error: null });
  if (!snapshot.library?.length) {
    // nada que guardar aún, pero el permiso se pide ya, con el usuario delante
    try { await getToken(true); return { ok: true, empty: true }; }
    catch (e) { write({ on: false, error: null }); return { ok: false, code: e.code || "error" }; }
  }
  const r = await saveToDrive(snapshot, { interactive: true });
  // sin permiso no queda encendida a medias; sin red sí: se reintenta sola
  if (!r.ok && r.code !== "network") write({ on: false, error: null });
  return r;
}

export function disableDrive() { write({ on: false, error: null }); }

/** Al abrir la app o volver a ella: guarda si toca. */
export async function saveIfDue(getSnapshot) {
  const st = read();
  if (!driveSupported() || !st.on) return null;
  const now = Date.now();
  if (now - (st.lastAt || 0) < EVERY && now >= (st.lastAt || 0)) return null;
  if (st.error && now - (st.triedAt || 0) < RETRY && now >= (st.triedAt || 0)) return null;
  return saveToDrive(getSnapshot());
}

/** Copias de Butaca en el Drive del usuario (de todos sus dispositivos), la última primero. */
export function listDriveCopies() {
  const q = encodeURIComponent("trashed=false and appProperties has { key='butaca' and value='copia' }");
  return withToken(true, async (token) => {
    const r = await call(token, `${FILES}?q=${q}&orderBy=modifiedTime desc&pageSize=20&fields=files(id,name,modifiedTime,appProperties)`);
    return (r.files || []).map((f) => ({
      id: f.id,
      name: (f.name || "").replace(/^Butaca · copia de /, "").replace(/\.json$/, "") || "Otro dispositivo",
      at: Date.parse(f.modifiedTime) || 0,
      count: Number(f.appProperties?.count) || 0,
    }));
  });
}

export const readDriveCopy = (id) =>
  withToken(true, (token) => call(token, `${FILES}/${encodeURIComponent(id)}?alt=media`));

/** Tras recuperar: este dispositivo sigue guardando la suya cada semana. */
export function keepSaving() { write({ on: true, onAt: Date.now(), error: null }); }
