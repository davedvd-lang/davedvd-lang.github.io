// Avisos de capítulos (Android): «Severance — Hoy sale el T2·E4».
//
// Sin servidor: las fechas ya las sabemos (fetchMyEpisodes, lo mismo que «De tus
// series» en Novedades), así que al abrir la app se programan notificaciones LOCALES
// para los próximos capítulos de tus series, a las 10:00 del día de emisión. Android
// las dispara aunque la app esté cerrada, y las recupera si reinicias el móvil.
//
// Qué avisa:
//   - series que estás viendo o en pausa: cada capítulo nuevo;
//   - series que ya viste enteras: solo si vuelven (primer capítulo de temporada);
//   - series en «Por ver»: solo el estreno (no cada capítulo de algo que no empezaste).
//
// Y por encima de eso manda la campana de cada serie (`item.alerts`): false = de esta
// no quiero avisos; true = de esta, cada capítulo; sin tocar = lo de arriba.
//
// En cada sincronización se cancelan los avisos nuestros y se programan los vigentes:
// si abandonas una serie o cambia una fecha, no queda ningún aviso viejo.
// Apagados por defecto: se piden con permiso, desde Novedades o Stats.
import { isNative } from "./native.js";
import { fetchMyEpisodes } from "./enrich.js";

const ALERTS_KEY = "butaca:alerts:v1";
const CHANNEL = "capitulos";
const HOUR = 10;     // hora del aviso, el día que sale
const MAX = 40;      // de sobra (Android admite cientos de alarmas por app)

/** Solo en la app nativa. Los tests activan el mismo camino con un plugin simulado. */
export const alertsSupported = () =>
  isNative() || (typeof window !== "undefined" && !!window.__BUTACA_NOTIFY_TEST__);

export function alertsEnabled() {
  try { return localStorage.getItem(ALERTS_KEY) === "1"; } catch { return false; }
}

function setEnabled(on) {
  try { localStorage.setItem(ALERTS_KEY, on ? "1" : "0"); } catch { /* nada */ }
}

/* OJO: devuelve { ln }, nunca el plugin suelto. Los plugins de Capacitor son un proxy
   que responde a cualquier nombre, también a `then`: devuelto desde una función async,
   JavaScript lo toma por una promesa y la espera no acaba nunca. (Pasó en la 1.8: el
   interruptor no hacía nada en el móvil. smoke30 lo prueba con el puente real.) */
async function plugin() {
  if (typeof window !== "undefined" && window.__BUTACA_NOTIFY_TEST__) return { ln: window.__BUTACA_NOTIFY_TEST__ };
  if (!isNative()) return { ln: null };
  try {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    return { ln: LocalNotifications };
  } catch { return { ln: null }; }
}

/** Id estable por capítulo (entero positivo de 31 bits): reprogramar no duplica. */
function alertId(tmdbId, s, e) {
  let h = 7;
  for (const c of `${tmdbId}:${s}:${e}`) h = (h * 31 + c.charCodeAt(0)) | 0;
  return (h & 0x7fffffff) || 1;
}

const atOf = (ymd) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d, HOUR, 0, 0);
};

/** Título y texto del aviso. */
export function alertText(ev) {
  const ep = `T${ev.season}·E${ev.episode}`;
  const named = ev.name && !/^(episodio|episode|capítulo)\s*\d+$/i.test(ev.name.trim()) ? `: «${ev.name}»` : "";
  if (ev.kind === "series") return { title: ev.item.title, body: `Hoy se estrena (${ep})${named}` };
  if (ev.kind === "season") return { title: ev.item.title, body: `Vuelve con la temporada ${ev.season}: hoy sale el ${ep}` };
  return { title: ev.item.title, body: `Hoy sale el ${ep}${named}` };
}

/** Qué capítulos merecen aviso (ver arriba). `item`: la serie tal como está ahora. */
export function alertWorthy(ev, item = ev.item) {
  const scope = alertScope(item);
  return scope === "all" || (scope !== "none" && ev.episode === 1);
}

/** De qué avisa esta serie: "all" cada capítulo, "back" solo si vuelve, "premiere" solo
    el estreno, "none" nada. */
export function alertScope(item) {
  if (item.alerts === true) return "all";
  if (item.alerts === false || item.status === "dropped" || item.status === "skipped") return "none";
  if (item.status === "watching" || item.status === "paused") return "all";
  return item.status === "watched" ? "back" : "premiere";
}

async function clearOurs(p, tmdbId = null) {
  if (!p) return;
  try {
    const { notifications = [] } = await p.getPending();
    const ours = notifications.filter((n) => n.extra?.butaca && (!tmdbId || n.extra.tmdbId === tmdbId));
    if (ours.length) await p.cancel({ notifications: ours.map((n) => ({ id: n.id })) });
  } catch { /* nada que cancelar */ }
}

/** Pide permiso (si hace falta) y los activa. Devuelve true si quedan activados. */
export async function enableAlerts() {
  const { ln: p } = await plugin();
  if (!p) return false;
  let perm = await p.checkPermissions().catch(() => ({ display: "denied" }));
  if (perm.display !== "granted") perm = await p.requestPermissions().catch(() => ({ display: "denied" }));
  const ok = perm.display === "granted";
  setEnabled(ok);
  return ok;
}

export async function disableAlerts() {
  setEnabled(false);
  const { ln: p } = await plugin();
  await clearOurs(p);
}

/** Campana apagada: fuera ya los avisos de esa serie, sin esperar a la sincronización
    (que puede no llegar si cierras la app enseguida). */
export async function cancelSeriesAlerts(tmdbId) {
  const { ln: p } = await plugin();
  await clearOurs(p, tmdbId);
}

/** Reprograma los avisos de tus series. Devuelve cuántos quedaron programados, o -1 si
    Android ya no da permiso (los quitaste en sus Ajustes): la app apaga el interruptor. */
export async function syncAlerts(lib, apiKey) {
  if (!alertsEnabled() || !apiKey) return 0;
  const { ln: p } = await plugin();
  if (!p) return 0;
  const perm = await p.checkPermissions().catch(() => ({ display: "denied" }));
  if (perm.display !== "granted") return -1;
  const events = await fetchMyEpisodes(lib, apiKey).catch(() => []);
  const now = new Date();
  const seen = new Set();
  const due = events
    .filter((ev) => alertWorthy(ev))
    .map((ev) => ({ ev, at: atOf(ev.date), id: alertId(ev.item.tmdbId, ev.season, ev.episode) }))
    .filter(({ at, id }) => at > now && !seen.has(id) && seen.add(id))
    .slice(0, MAX);
  try {
    await p.createChannel?.({
      id: CHANNEL, name: "Capítulos nuevos",
      description: "El día que sale un capítulo de una serie que sigues", importance: 3,
    });
  } catch { /* Android < 8 o ya existe */ }
  await clearOurs(p);
  // ¿apagados mientras se consultaban las fechas? entonces no se programa nada
  if (!due.length || !alertsEnabled()) return 0;
  try {
    await p.schedule({
      notifications: due.map(({ ev, at, id }) => ({
        id,
        ...alertText(ev),
        channelId: CHANNEL,
        schedule: { at, allowWhileIdle: true },
        // imprescindible: por defecto el plugin los quiere EXACTOS y, sin ese permiso
        // (quitado del manifiesto a propósito), abre los Ajustes de «Alarmas y
        // recordatorios» en cada sincronización — pasó en la 1.8
        isExactNotification: false,
        extra: { butaca: true, tmdbId: ev.item.tmdbId },
      })),
    });
  } catch { return 0; }
  return due.length;
}

/** Al tocar un aviso, `fn(tmdbId)` (la app abre la ficha de esa serie). */
export async function onAlertTap(fn) {
  const { ln: p } = await plugin();
  if (!p) return () => {};
  try {
    const handle = await p.addListener("localNotificationActionPerformed", (a) => {
      const id = a?.notification?.extra?.tmdbId;
      if (id) fn(id);
    });
    return () => handle?.remove?.();
  } catch { return () => {}; }
}
