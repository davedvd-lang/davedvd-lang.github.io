import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownAZ, Ban, Bell, BellOff, CalendarDays, Check, ChevronDown, ChevronRight, Clapperboard, Clock3, Dices,
  CloudDownload, CloudUpload, Download, Film, Flame, Globe, History, Home, KeyRound, Pause, Play, Plus, Popcorn,
  Repeat, RotateCcw, Search, Share2, Sparkles, Star, StickyNote, ThumbsDown, Timer,
  Trash2, Tv, Upload, X,
} from "lucide-react";
import { seedLibrary, catalogFor } from "./data.js";
import {
  checkSeasonUpdates, enrichPosters, freeCacheSpace, fetchClassics, fetchExtras, fetchSeasonDates, fetchTrending, hasBuiltInKey, hasOwnTmdbKey, hydrateTmdbItem, loadPosterCache,
  loadTmdbKey, posterKey, saveTmdbKey, searchTmdb, fetchStarterPicks, fetchNews, fetchMyEpisodes, dayFromToday, NOT_MINE, genreES, readableTitles, readableCards, localTitles, needsLocalTitle,
} from "./enrich.js";
import { shareCard, shareRecap } from "./share.js";
import { buildRecap, recapSeason, recapYear, seenAt } from "./recap.js";
import { TMDB_LOGO, JUSTWATCH_LOGO } from "./brand.js";
import { isNative, saveBlob } from "./native.js";
import { useBackLayer } from "./back.js";
import { alertScope, alertsEnabled, alertsSupported, alertWorthy, cancelSeriesAlerts, disableAlerts, enableAlerts, onAlertTap, syncAlerts } from "./alerts.js";
import { disableDrive, driveLate, driveState, driveSupported, enableDrive, keepSaving, listDriveCopies, onDriveState, readDriveCopy, saveIfDue, saveToDrive } from "./drive.js";
import {
  COUNTRY_GROUPS, countryAsked, countryFlag, countryIsGuess, countryName, countryOptions, countryScope, filmaffinityEdition,
  getAlso, getCountry, richerCountries, setAlone, setAlso, setCountry, shouldAskCountry, titlesAre, wantsAlone,
} from "./country.js";
import Videoclub from "./videoclub.jsx";
import { backupEnabled, mirrorStatus, onMirrorStatus, scheduleMirror, takeRestoredCount } from "./backup.js";

/** Versión de la app (de android/app/build.gradle, ver build.mjs): Stats la enseña
    para saber de un vistazo si la de la tienda ya es la última. */
const APP_VERSION = typeof __BUTACA_VERSION__ !== "undefined" ? __BUTACA_VERSION__ : { name: "", code: 0 };

/* ---------- helpers de dominio ---------- */

const STATUS = {
  watching: { label: "Viendo", single: "Viendo", icon: Play },
  watchlist: { label: "Por ver", single: "Por ver", icon: Clock3 },
  paused: { label: "En pausa", single: "En pausa", icon: Pause },
  watched: { label: "Vistas", single: "Vista", icon: Check },
  dropped: { label: "Abandonadas", single: "Abandonada", icon: Ban },
  skipped: { label: "No me interesa", single: "No me interesa", icon: ThumbsDown },
};

/* estados ofrecidos por tipo: «En pausa» solo tiene sentido en series */
const STATUSES_FOR = {
  movie: ["watchlist", "watching", "watched", "dropped", "skipped"],
  series: ["watchlist", "watching", "paused", "watched", "dropped", "skipped"],
};

/** ¿Son el mismo título? Con TMDB manda el id — hay remakes con el mismo nombre
    (dos «Masters of the Universe», dos «Desafío total», dos «Hércules»…).
    Sin id comparamos título + tipo + año, y el año debe coincidir EXACTAMENTE.
    Antes bastaba con que a uno le faltara el año para dar dos pelis por la misma:
    TMDB devuelve `year: ""` cuando aún no hay fecha de estreno, así que el remake
    de 2026 se confundía con el original de los 80 y las acciones (marcar vista,
    puntuar) caían sobre la película equivocada. Ante la duda, mejor dos fichas
    separadas —que se pueden borrar— que dos películas fundidas en una. */
const sameItem = (a, b) =>
  a.type === b.type &&
  (a.tmdbId && b.tmdbId
    ? a.tmdbId === b.tmdbId
    : a.title === b.title && (a.year || "") === (b.year || ""));

/** Clave estable para sets/mapas con la misma regla que sameItem. */
const itemKey = (i) => `${i.type}:${i.tmdbId || `${i.title}·${i.year || ""}`}`;

function seriesProgress(item) {
  const seasons = item.seasons || []; // datos antiguos o incompletos: no reventar el render
  const total = seasons.reduce((n, s) => n + s.eps, 0);
  const seen = seasons.reduce((n, s) => n + s.watched, 0);
  let next = null;
  for (let i = 0; i < seasons.length; i++) {
    if (seasons[i].watched < seasons[i].eps) {
      next = { season: i + 1, ep: seasons[i].watched + 1 };
      break;
    }
  }
  return { total, seen, pct: total ? Math.round((seen / total) * 100) : 0, next };
}

const epLabel = (n) => (n ? `T${n.season}·E${n.ep}` : "");

/** «12 de marzo de 2026» a partir de "2026-03-12" (o null si no hay fecha). */
const longDate = (iso) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null
    : new Date(t).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
};

/** Último episodio visto ("T1·E8") o null si no ha empezado. */
function lastSeenLabel(item) {
  if (item.type !== "series") return null;
  let last = null;
  (item.seasons || []).forEach((s, i) => { if (s.watched > 0) last = `T${i + 1}·E${s.watched}`; });
  return last;
}

/** Fija el último episodio visto: temporadas previas completas, posteriores a cero.
    Repetir el toque sobre el mismo episodio lo desmarca. */
function withLastEpisode(i, seasonIdx, ep) {
  const already =
    i.seasons[seasonIdx].watched === ep &&
    i.seasons.every((s, si) =>
      si < seasonIdx ? s.watched === s.eps : si > seasonIdx ? s.watched === 0 : true
    );
  const target = already ? ep - 1 : ep;
  const seasons = i.seasons.map((s, si) =>
    si < seasonIdx ? { ...s, watched: s.eps } : si === seasonIdx ? { ...s, watched: target } : { ...s, watched: 0 }
  );
  return { ...i, seasons };
}

/** ¿Aún no se ha estrenado? (solo si TMDB nos dio la fecha completa) */
const notOutYet = (it) => (it.released || "") > dayFromToday(0);

/** «148 min», «3 temporadas» o, si aún no ha salido, «9 jul 2027». Vacío si no se sabe:
    TMDB no da la duración de una peli hasta que está cerca, y salía «undefined min». */
function lengthLabel(it) {
  if (notOutYet(it)) {
    const [y, m, d] = it.released.split("-").map(Number);
    return `sale el ${new Date(y, m - 1, d).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" }).replace(".", "")}`;
  }
  if (it.type === "movie") return it.runtime ? `${it.runtime} min` : "";
  return it.seasons?.length ? plural(it.seasons.length, "temporada", "temporadas") : "";
}

/** Duración estimada para ordenar: minutos de peli o total de la serie. */
const itemDuration = (it) =>
  it.type === "movie" ? (it.runtime || 999) : seriesProgress(it).total * 45;

/** Fecha de estreno: la completa si la tenemos (TMDB), si no el año. */
const releaseTs = (it) => {
  if (it.released) {
    const t = Date.parse(it.released);
    if (!Number.isNaN(t)) return t;
  }
  return it.year ? Date.UTC(it.year, 0, 1) : 0;
};

/* Cuándo la viste. Hay dos clases de «vista»: la que ves ahora (con fecha) y la que ya
   habías visto antes de apuntarla — al decir «vista» en Descubrir o en los primeros
   pasos. Esas son `past` (o no tienen fecha) y no cuentan como de este año.
   `dated`: la fecha es buena (sin él, puede ser solo el día en que la apuntaste).
   La fecha se lee SIEMPRE con seenAt (recap.js). */

/** «23 dic» si es de este año; «dic 2025» si no. */
function seenShort(i) {
  const d = new Date(seenAt(i));
  const opts = d.getFullYear() === new Date().getFullYear() ? { day: "numeric", month: "short" } : { month: "short", year: "numeric" };
  return d.toLocaleDateString("es-ES", opts).replace(".", "");
}

/** Vistas dudosas: se apuntaron ya vistas (fecha = el instante de añadirlas), de cuando
    Descubrir les ponía la de ese día. `past`: apuesta para preseleccionar — si alrededor
    se añadió algo más, era una tanda de Descubrir y no la peli que acababas de ver. */
function doubtfulSeen(lib) {
  return lib
    .filter((i) => i.status === "watched" && seenAt(i) && !i.dated && Math.abs(i.watchedAt - (i.addedAt || 0)) < 5000)
    .map((item) => ({ item, past: lib.some((o) => o !== item && Math.abs((o.addedAt || 0) - item.addedAt) < 3 * 60e3) }))
    .sort((a, b) => b.item.addedAt - a.item.addedAt);
}

/** Orden por estrellas: dir -1 = mejores primero, 1 = peores primero. */
const byRating = (dir) => (a, b) =>
  (b.rating ? 1 : 0) - (a.rating ? 1 : 0)
  || dir * ((a.rating || 0) - (b.rating || 0))
  || (seenAt(b) || b.addedAt || 0) - (seenAt(a) || a.addedAt || 0);

const SORTS = {
  added: { label: "Reciente", icon: History, fn: (a, b) => (b.addedAt || 0) - (a.addedAt || 0) },
  release: { label: "Estreno", icon: CalendarDays, fn: (a, b) => releaseTs(b) - releaseTs(a) },
  duration: { label: "Duración", icon: Timer, fn: (a, b) => itemDuration(a) - itemDuration(b) },
  alpha: { label: "A–Z", icon: ArrowDownAZ, fn: (a, b) => a.title.localeCompare(b.title, "es") },
  // por nota (solo donde hay puntuadas): las sin nota siempre al final; empate, la más reciente
  best: { label: "Mejores", icon: Star, rated: true, fn: byRating(-1) },
  worst: { label: "Peores", icon: ThumbsDown, rated: true, fn: byRating(1) },
};

/* ---------- diario de actividad (para racha y récords) ---------- */

const ACT_KEY = "butaca:activity:v1";

/* Sitio para guardar. localStorage admite unos 5,2 millones de caracteres y no crece: la
   mayor videoteca real que hemos visto (unos 6.000 títulos, 25 dic 2026) ya iba por el 77 %, y al llenarse la
   app dejaba de guardar SIN DECIRLO. Ahora se guarda más ligera (`lean`) y, si aun así
   se acerca al tope o no cabe, se avisa en todas las pantallas. */
const NEARLY_FULL = 4.5e6; // caracteres de la videoteca
let room = "ok"; // "ok" | "near" | "full"
const roomListeners = new Set();
function setRoom(next) {
  if (next === room) return;
  room = next;
  roomListeners.forEach((fn) => fn(next));
}

/** Guarda lo que importa (videoteca, racha). Si localStorage está lleno, tira las
    cachés —prescindibles— y lo intenta otra vez: tus datos primero. */
function saveImportant(key, value) {
  const text = JSON.stringify(value);
  const near = () => { if (key === LIB_KEY) setRoom(text.length > NEARLY_FULL ? "near" : "ok"); };
  try { localStorage.setItem(key, text); near(); }
  catch {
    freeCacheSpace();
    try { localStorage.setItem(key, text); near(); } catch { setRoom("full"); }
  }
}

/** El cartel de los títulos sin color propio (casi todos): no hace falta guardarlo. */
const plainPoster = (type) => ({ from: "#3b4863", to: "#0b0e16", emoji: type === "series" ? "📺" : "🎬" });

/** Un título tal como se guarda: sin lo que se puede volver a tener. De lo que no te
    interesa (en una videoteca de Descubrir, la inmensa mayoría) no se guarda la sinopsis:
    si abres su ficha se pide otra vez (extras.synopsis). */
function lean(i) {
  const { poster, synopsis, synopsisEn, ...rest } = i;
  const plain = plainPoster(i.type);
  if (poster && (poster.from !== plain.from || poster.to !== plain.to || poster.emoji !== plain.emoji)) rest.poster = poster;
  if (synopsis && !(i.status === "skipped" && i.tmdbId)) {
    rest.synopsis = synopsis;
    if (synopsisEn) rest.synopsisEn = true;
  }
  return rest;
}

export function loadActivity() {
  try { return JSON.parse(localStorage.getItem(ACT_KEY)) || {}; } catch { return {}; }
}

const dayStr = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Días seguidos con actividad, contando hacia atrás (hoy sin actividad aún no la rompe). */
function streakOf(activity) {
  const d = new Date();
  let n = 0;
  // un 0 también es un día con Butaca: marcaste en Descubrir cosas ya vistas
  const active = () => activity[dayStr(d)] !== undefined;
  if (!active()) d.setDate(d.getDate() - 1);
  while (active()) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

function hoursWatched(lib) {
  let min = 0;
  for (const it of lib) {
    if (it.type === "movie" && it.status === "watched") min += it.runtime || 110;
    if (it.type === "series") min += seriesProgress(it).seen * 45;
  }
  return Math.round(min / 60);
}

/* ---------- átomos de UI ---------- */

const PosterCtx = createContext({});

function Poster({ item, className = "", emojiClass = "text-4xl" }) {
  const cache = useContext(PosterCtx);
  const [broken, setBroken] = useState(false);
  const src = item.img || cache[posterKey(item)] || null;
  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden ${className}`}
      style={{ background: `linear-gradient(160deg, ${item.poster.from} -20%, ${item.poster.to} 85%)` }}
    >
      <span className={`${emojiClass} drop-shadow-lg`} aria-hidden>{item.poster.emoji}</span>
      {src && !broken && (
        <img
          src={src}
          alt=""
          loading="lazy"
          draggable={false}
          onError={() => setBroken(true)}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        />
      )}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_-10%,rgba(255,255,255,.14),transparent_55%)]" />
    </div>
  );
}

function ProgressBar({ pct, className = "" }) {
  return (
    <div className={`h-1.5 w-full overflow-hidden rounded-full bg-white/10 ${className}`}>
      <div
        className="h-full rounded-full bg-gradient-to-r from-brass to-brass2 transition-[width] duration-500 ease-out"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

function Stars({ value = 0, onChange }) {
  return (
    <div className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          onClick={onChange ? () => onChange(n) : undefined}
          className={onChange ? "active:scale-90 transition-transform" : "pointer-events-none"}
          aria-label={`${n} estrellas`}
        >
          <Star
            size={onChange ? 26 : 13}
            className={n <= value ? "fill-brass text-brass" : "text-fog/40"}
          />
        </button>
      ))}
    </div>
  );
}

/* Logo de TMDB para la atribución obligatoria. Reproducción fiel con el degradado
   oficial (verde→azul), sin distorsionar. Si se dispone del SVG/PNG oficial de
   themoviedb.org/about/logos, basta sustituir este componente por él. */
// Logo oficial de TMDB (data URI en brand.js). Su licencia exige el logo real,
// no una recreación. No alterar colores ni proporción (guía de marca).
function TmdbLogo({ className = "" }) {
  return <img src={TMDB_LOGO} className={className} alt="The Movie Database (TMDB)" />;
}

/* ---------- bienvenida (solo el primer arranque) ---------- */

const WELCOME_KEY = "butaca:welcome:v1";

function Welcome({ onEnter, onRecover }) {
  const [options, setOptions] = useState(countryOptions);
  const [code, setCode] = useState(options[0]);
  const pick = (c) => { setCode(c); setOptions((o) => (o.includes(c) ? o : [c, ...o.slice(0, 3)])); };
  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-ink" role="dialog" aria-modal="true">
    <div className="flex min-h-full flex-col items-center justify-center gap-5 px-6 pb-6 pt-[max(env(safe-area-inset-top),20px)] text-center [@media(max-height:720px)]:gap-3.5">
      <p className="text-6xl [@media(max-height:720px)]:hidden" aria-hidden>🍿</p>
      <div>
        <p className="flex items-center justify-center gap-2 text-sm font-semibold tracking-widest text-brass">BUTACA</p>
        <h1 className="mt-2 text-[26px] font-extrabold leading-tight tracking-tight text-snow">
          Gracias por hacerle<br />un hueco a Butaca 🧡
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-fog">Tu diario personal de series y películas.</p>
      </div>
      <ul className="space-y-3 text-left text-sm leading-relaxed text-fog [@media(max-height:720px)]:space-y-1.5 [@media(max-height:720px)]:leading-snug">
        <li className="flex gap-2.5"><span aria-hidden>🎬</span> <span>Apunta lo que ves: capítulos, notas y revisionados en un toque.</span></li>
        <li className="flex gap-2.5"><span aria-hidden>🔥</span> <span>¿Sin plan? Abre <b className="text-snow">Descubrir</b> y desliza como en las apps de citas.</span></li>
        <li className="flex gap-2.5"><span aria-hidden>🔒</span> <span>Todo se guarda <b className="text-snow">solo en tu dispositivo</b> — sin cuentas ni rastreos.</span></li>
      </ul>
      <div role="group" aria-label="Tu país">
        <p className="text-sm font-bold text-snow">¿En qué país estás?</p>
        <p className="mb-3 mt-1 text-xs leading-relaxed text-fog">Para enseñarte sus estrenos, dónde ver cada título y cómo se llama allí.</p>
        <CountryChips options={options} value={code} onPick={pick} center />
      </div>
      <button
        onClick={() => onEnter(code)}
        className="rounded-full bg-brass px-8 py-3.5 text-base font-bold text-ink shadow-lg shadow-brass/30 transition-transform active:scale-95"
      >
        Entrar a la sala 🎟️
      </button>
      {onRecover && (
        <button onClick={onRecover} className="-mt-2 flex items-center gap-1.5 text-sm font-semibold text-fog transition-colors active:text-snow">
          <CloudDownload size={15} className="text-mint" /> ¿Ya usabas Butaca? Recupera tu copia
        </button>
      )}
    </div>
    </div>
  );
}

/* ---------- guía rápida ----------
   Idea del usuario: su sobrino y su pareja instalaron Butaca y no sabían, por ejemplo,
   que se puede ver cuándo sale cada capítulo. Cinco pasos que se prueban con el dedo,
   cada uno con su porqué. Sale una vez, tras la bienvenida, y se puede saltar; quien ya
   usaba la app la ve ofrecida en Hoy, y siempre está en Stats. */

const TOUR_KEY = "butaca:tour:v1";
const tourSeen = () => { try { return !!localStorage.getItem(TOUR_KEY); } catch { return true; } };
const markTourSeen = () => { try { localStorage.setItem(TOUR_KEY, "1"); } catch { /* nada */ } };

/** Capítulos de mentira para practicar: tocar = visto; mantener = fecha. */
function TourEpisodes({ hold }) {
  const [seen, setSeen] = useState(hold ? 4 : 2);
  const [msg, setMsg] = useState(null);
  const timer = useRef(null);
  const fired = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const date = (n) => {
    const d = new Date(); d.setDate(d.getDate() + (n - 5) * 7 + 2); // el 5, pasado mañana
    return `🗓️ T1·E${n} ${n >= 5 ? "sale" : "se emitió"} el ${d.toLocaleDateString("es-ES", { day: "numeric", month: "long" })}`;
  };
  const down = (n) => {
    if (!hold) return;
    fired.current = false;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { fired.current = true; setMsg({ ok: true, text: date(n) }); }, 450);
  };
  const up = () => clearTimeout(timer.current);
  const tap = (n) => {
    if (!hold) { setSeen(n); setMsg({ ok: true, text: `T1·E${n} visto${n === 1 ? "" : n === 2 ? ", y el de antes también" : `, y los ${n - 1} de antes también`}` }); return; }
    if (!fired.current) setMsg({ ok: false, text: "Un poquito más: deja el dedo puesto" });
    fired.current = false;
  };
  return (
    <div className="w-full rounded-3xl bg-panel p-4 ring-1 ring-line">
      <p className="mb-3 flex items-center justify-between text-sm font-bold text-snow">
        Temporada 1 <span className="text-xs font-semibold text-fog">{seen}/8</span>
      </p>
      <div className="grid grid-cols-8 gap-1.5">
        {Array.from({ length: 8 }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            onClick={() => tap(n)}
            onPointerDown={() => down(n)}
            onPointerUp={up}
            onPointerLeave={up}
            onContextMenu={(e) => e.preventDefault()}
            aria-label={`Capítulo de prueba ${n}`}
            className={`flex aspect-square select-none items-center justify-center rounded-lg text-xs font-bold transition-all active:scale-90 ${n <= seen ? "bg-brass text-ink" : "bg-white/5 text-fog ring-1 ring-line"}`}
          >
            {n <= seen ? <Check size={14} strokeWidth={3.5} /> : n}
          </button>
        ))}
      </div>
      <p key={msg?.text} role="status" className={`animate-fadein mt-3 flex min-h-9 items-center justify-center rounded-xl px-3 py-2 text-center text-xs font-semibold ${msg ? (msg.ok ? "bg-mint/10 text-mint" : "bg-brass/10 text-brass2") : "text-fog"}`}>
        {msg?.text || (hold ? "👆 Mantén pulsado uno" : "👆 Toca uno")}
      </p>
    </div>
  );
}

function TourStates() {
  const row = (Icon, label, why, cls) => (
    <div className="flex items-center gap-3 rounded-2xl bg-panel px-3.5 py-3 ring-1 ring-line">
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${cls}`}><Icon size={15} strokeWidth={2.5} /></span>
      <span className="text-sm font-bold text-snow">{label}</span>
      <span className="ml-auto text-right text-xs text-fog">{why}</span>
    </div>
  );
  return (
    <div className="w-full space-y-2">
      {row(Clock3, "Por ver", "me la apunto", "bg-brass/15 text-brass")}
      {row(Play, "Viendo", "estoy con ella", "bg-white/10 text-snow")}
      {row(Check, "Vista", "ya cayó: le pongo nota", "bg-mint/15 text-mint")}
    </div>
  );
}

function TourSwipe() {
  const tag = (text, cls, pos) => <span className={`absolute whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${cls} ${pos}`}>{text}</span>;
  return (
    <div className="relative mx-auto h-52 w-full max-w-xs">
      <div className="absolute left-1/2 top-1/2 flex h-32 w-24 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-2xl bg-gradient-to-br from-brass/60 to-mint/30 text-4xl shadow-xl shadow-black/40 ring-1 ring-brass/40" aria-hidden>🎬</div>
      {tag("⬆ Por ver", "bg-brass/15 text-brass2 ring-brass/30", "left-1/2 top-0 -translate-x-1/2")}
      {tag(<>⬅ No me<br />interesa</>, "bg-white/5 text-snow ring-line text-center leading-tight", "left-1 top-1/2 -translate-y-1/2")}
      {tag("Vista ➡", "bg-mint/15 text-mint ring-mint/30", "right-2 top-1/2 -translate-y-1/2")}
      {tag("⬇ Otro día", "bg-white/5 text-fog ring-line", "bottom-0 left-1/2 -translate-x-1/2")}
    </div>
  );
}

function TourBell() {
  const [on, setOn] = useState(false);
  return (
    <div className="w-full">
      <div className="flex items-center gap-3 rounded-2xl bg-panel p-2.5 ring-1 ring-line">
        <span className="flex h-16 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#3b4863] to-ink text-xl" aria-hidden>📺</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold text-snow">Tu serie</span>
          <span className="mt-1 flex items-center gap-1.5 text-[11px] text-fog">
            <span className="rounded-full bg-white/5 px-2 py-0.5 font-bold text-snow ring-1 ring-line">T1·E5</span> Mañana
          </span>
        </span>
        {alertsSupported() && (
          <button
            onClick={() => setOn(!on)}
            aria-pressed={on}
            aria-label="Campana de prueba"
            className={`flex h-11 w-11 items-center justify-center rounded-full transition-transform active:scale-90 ${on ? "text-brass" : "text-fog"}`}
          >
            {on ? <Bell size={20} className="fill-brass/20" /> : <BellOff size={20} />}
          </button>
        )}
      </div>
      {alertsSupported() && (
        <p role="status" className={`mt-3 min-h-5 text-center text-xs font-semibold ${on ? "text-mint" : "text-fog"}`}>
          {on ? "🔔 «Hoy sale el T1·E5»: así te avisaría" : "👆 Toca la campana"}
        </p>
      )}
    </div>
  );
}

const TOUR = [
  {
    title: "Cada título, en su sitio", demo: () => <TourStates />,
    text: <>Pulsa <b className="text-brass">+</b>, busca una peli o serie y di cómo la llevas.</>,
    why: "Así Butaca sabe qué proponerte esta noche y qué has visto ya.",
  },
  {
    title: "Marca por dónde vas", demo: () => <TourEpisodes key="toca" />,
    text: "Abre una serie y toca el último capítulo que has visto. Pruébalo aquí.",
    why: "Con uno basta: los de antes se marcan solos, y en Hoy te espera el siguiente.",
  },
  {
    title: "¿Cuándo sale un capítulo?", demo: () => <TourEpisodes key="mantén" hold />,
    text: <>Deja el dedo <b className="text-snow">puesto</b> sobre cualquiera y verás su fecha.</>,
    why: "El próximo no hay ni que buscarlo: sale arriba, al abrir la serie.",
  },
  {
    title: "¿No sabes qué ver?", demo: () => <TourSwipe />,
    text: <>En <b className="text-snow">Descubrir</b>, desliza cada carta hacia donde toque. Si la tocas, se abre su ficha.</>,
    why: "Lo que ya has decidido no vuelve a salir. Lo de «otro día», sí.",
  },
  {
    title: "Que no se te pase nada", demo: () => <TourBell />,
    text: <>En <b className="text-snow">Novedades</b> tienes los estrenos y lo nuevo de tus series.</>,
    why: () => (alertsSupported()
      ? "Los avisos vienen apagados: tú decides si los quieres y de qué series."
      : "Así te enteras de que vuelve algo que te gustaba sin tener que buscarlo."),
  },
];

function Tour({ onDone }) {
  const [at, setAt] = useState(0);
  // «atrás» vuelve al paso anterior; en el primero, cierra
  useBackLayer(true, () => { if (at > 0) { setAt(at - 1); return false; } return onDone(); });
  const step = TOUR[at];
  const last = at === TOUR.length - 1;
  return (
    <div className="fixed inset-0 z-[65] flex flex-col bg-ink" role="dialog" aria-modal="true" aria-label="Guía rápida">
      <header className="mx-auto flex w-full max-w-md items-center justify-between px-5 pt-[max(env(safe-area-inset-top),20px)]">
        <p className="text-xs font-semibold tracking-widest text-brass">GUÍA RÁPIDA · {at + 1} DE {TOUR.length}</p>
        <button onClick={onDone} className="rounded-full px-3 py-1.5 text-xs font-semibold text-fog ring-1 ring-line active:scale-95">
          {last ? "Cerrar" : "Saltar"}
        </button>
      </header>
      <div key={at} className="animate-fadein mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col overflow-y-auto px-6 py-4">
        <div className="my-auto">
          <div className="flex min-h-52 items-center">{step.demo()}</div>
          <h2 className="mt-6 text-2xl font-extrabold leading-tight tracking-tight text-snow">{step.title}</h2>
          <p className="mt-2 text-[15px] leading-relaxed text-fog">{step.text}</p>
          <p className="mt-3 flex gap-2 rounded-2xl bg-brass/10 p-3 text-[13px] leading-relaxed text-brass2 ring-1 ring-brass/20">
            <span aria-hidden>💡</span> <span>{typeof step.why === "function" ? step.why() : step.why}</span>
          </p>
          {last && <p className="mt-3 text-center text-xs text-fog/80">Esta guía la tienes siempre en Stats.</p>}
        </div>
      </div>
      <footer className="mx-auto w-full max-w-md px-6 pb-[max(env(safe-area-inset-bottom),20px)] pt-2">
        <div className="mb-4 flex justify-center gap-1.5" aria-hidden>
          {TOUR.map((_, i) => <span key={i} className={`h-1.5 rounded-full transition-all ${i === at ? "w-5 bg-brass" : "w-1.5 bg-white/15"}`} />)}
        </div>
        <div className="flex gap-2.5">
          {at > 0 && (
            <button onClick={() => setAt(at - 1)} className="rounded-full px-5 py-3.5 text-sm font-bold text-fog ring-1 ring-line transition-transform active:scale-95">Atrás</button>
          )}
          <button
            onClick={() => (last ? onDone() : setAt(at + 1))}
            className="flex-1 rounded-full bg-brass py-3.5 text-sm font-bold text-ink shadow-lg shadow-brass/25 transition-transform active:scale-95"
          >
            {last ? "¡Entendido! 🎬" : "Siguiente"}
          </button>
        </div>
      </footer>
    </div>
  );
}

/* ---------- primeros pasos: «¿Qué has visto ya?» ----------
   Quien instala Butaca llega a una videoteca vacía y, antes de que la app le sirva
   de algo, tiene que buscar títulos uno a uno: ahí se iba la mayoría. Aquí, en un
   minuto, toca las carátulas de lo que ya ha visto y empieza con su historial.
   Un toque = vista; dos = la quiere ver (pelis) o la está viendo (series). */

const STARTER_CYCLE = { movie: ["watched", "watchlist"], series: ["watched", "watching"] };
const STARTER_BADGE = {
  watched: { text: "✓ Vista", cls: "bg-mint text-ink" },
  watchlist: { text: "＋ Por ver", cls: "bg-brass text-ink" },
  watching: { text: "▶ Viendo", cls: "bg-snow text-ink" },
};
const STARTER_PAGES = 4;

function QuickStart({ apiKey, onDone, onSkip }) {
  const [tab, setTab] = useState("movie");
  const [lists, setLists] = useState({ movie: null, series: null }); // null = cargando
  const [pages, setPages] = useState({ movie: 1, series: 1 });
  const [more, setMore] = useState(false);
  const [picks, setPicks] = useState({}); // "movie:603" → { item, status }
  const [saving, setSaving] = useState(null); // { done, total } mientras se añade
  useBackLayer(true, () => (saving ? false : onSkip())); // mientras guarda, no se va

  useEffect(() => {
    for (const type of ["movie", "series"]) {
      fetchStarterPicks(type, apiKey, 1).then((items) => setLists((l) => ({ ...l, [type]: items })));
    }
  }, [apiKey]);

  const loadMore = async () => {
    if (more) return;
    setMore(true);
    const page = pages[tab] + 1;
    const items = await fetchStarterPicks(tab, apiKey, page);
    setLists((l) => {
      const have = new Set(l[tab].map((c) => c.tmdbId));
      return { ...l, [tab]: [...l[tab], ...items.filter((c) => !have.has(c.tmdbId))] };
    });
    setPages((p) => ({ ...p, [tab]: page }));
    setMore(false);
  };

  const keyOf = (c) => `${c.type}:${c.tmdbId}`;
  const toggle = (c) => {
    setPicks((p) => {
      const cycle = STARTER_CYCLE[c.type];
      const now = p[keyOf(c)]?.status;
      const next = now ? cycle[cycle.indexOf(now) + 1] : cycle[0];
      const copy = { ...p };
      if (next) copy[keyOf(c)] = { item: c, status: next };
      else delete copy[keyOf(c)];
      return copy;
    });
  };

  const chosen = Object.values(picks);
  const countOf = (type) => chosen.filter((p) => p.item.type === type).length;
  const list = lists[tab];
  const failed = list?.length === 0; // esa pestaña no pudo cargar (sin red)
  const offline = lists.movie?.length === 0 && lists.series?.length === 0;

  const finish = async () => {
    setSaving({ done: 0, total: chosen.length });
    await onDone(chosen, (done) => setSaving({ done, total: chosen.length }));
  };

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-ink" role="dialog" aria-modal="true" aria-label="Primeros pasos">
      <header className="px-5 pt-[max(env(safe-area-inset-top),20px)] tab:gutter">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold tracking-widest text-brass">PRIMEROS PASOS</p>
          {!saving && (
            <button onClick={onSkip} className="rounded-full px-3 py-1.5 text-xs font-semibold text-fog ring-1 ring-line active:scale-95">
              Saltar
            </button>
          )}
        </div>
        <h2 className="mt-1 text-[24px] font-extrabold leading-tight tracking-tight text-snow">¿Qué has visto ya?</h2>
        <p className="mt-1.5 text-xs leading-relaxed text-fog">
          Toca lo que ya has visto y Butaca arranca con tu historial.{" "}
          <span className="text-snow">Un toque = vista</span> · dos ={" "}
          <span className="text-snow">{tab === "series" ? "la estás viendo" : "la quieres ver"}</span>.
        </p>
        <div className="mt-3 flex gap-2" role="tablist">
          {[["movie", "Pelis"], ["series", "Series"]].map(([t, label]) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition-colors ${tab === t ? "bg-brass text-ink" : "bg-white/5 text-fog ring-1 ring-line"}`}
            >
              {label}{countOf(t) ? ` · ${countOf(t)}` : ""}
            </button>
          ))}
        </div>
      </header>

      <div className="mt-3 flex-1 overflow-y-auto px-5 pb-4 tab:gutter">
        {failed ? (
          <p className="mt-10 text-center text-sm leading-relaxed text-fog">
            Ahora mismo no hay conexión. Puedes saltarte esto y añadir títulos luego con el botón{" "}
            <span className="font-bold text-brass">[+]</span>.
          </p>
        ) : !list ? (
          <div className="grid grid-cols-3 gap-2.5 tab:grid-cols-5 wide:grid-cols-7" aria-label="Cargando">
            {Array.from({ length: 9 }, (_, i) => <div key={i} className="aspect-[2/3] animate-pulse rounded-xl bg-panel" />)}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2.5 tab:grid-cols-5 wide:grid-cols-7">
              {list.map((c) => {
                const st = picks[keyOf(c)]?.status;
                return (
                  <button
                    key={c.tmdbId}
                    onClick={() => toggle(c)}
                    aria-label={`${c.title}${st ? ` — ${STARTER_BADGE[st].text.slice(2)}` : ""}`}
                    aria-pressed={!!st}
                    className="relative overflow-hidden rounded-xl bg-panel ring-1 ring-line transition-transform active:scale-95"
                  >
                    <img src={c.img.replace("/w342/", "/w185/")} alt="" loading="lazy" className="aspect-[2/3] w-full object-cover" />
                    <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/85 to-transparent px-1.5 pb-1 pt-5 text-left text-[10px] font-semibold text-snow">
                      {c.title}
                    </span>
                    {st && (
                      <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-ink/55 ring-2 ring-inset ring-brass">
                        <span className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold ${STARTER_BADGE[st].cls}`}>{STARTER_BADGE[st].text}</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {pages[tab] < STARTER_PAGES && list.length > 0 && (
              <button
                onClick={loadMore}
                className="mx-auto mt-4 block rounded-full bg-panel px-5 py-2 text-xs font-bold text-snow ring-1 ring-line active:scale-95"
              >
                {more ? "Buscando…" : "Ver más"}
              </button>
            )}
          </>
        )}
      </div>

      <div className="border-t border-line bg-ink/95 px-5 pb-[max(env(safe-area-inset-bottom),14px)] pt-3 tab:gutter">
        <button
          onClick={finish}
          disabled={!chosen.length || !!saving}
          className="w-full rounded-full bg-brass py-3.5 text-sm font-bold text-ink shadow-lg shadow-brass/25 transition-transform active:scale-95 disabled:bg-panel disabled:text-fog disabled:shadow-none"
        >
          {saving
            ? `Preparando tu videoteca… ${saving.done}/${saving.total}`
            : chosen.length
              ? `Añadir ${chosen.length} a mi videoteca`
              : offline ? "Sin conexión" : "Toca lo que ya has visto"}
        </button>
      </div>
    </div>
  );
}

/* ---------- «Tu año en Butaca» (los números, en recap.js) ----------
   Historias a pantalla completa: tocar a la derecha avanza, a la izquierda vuelve, sin
   prisa (no pasan solas). Cada página solo existe si hay algo que contar. */

const RECAP_KEY = "butaca:recap:v1"; // { "2026": { movie: id, series: id, seen: true } }
function loadRecap(year) {
  try { return JSON.parse(localStorage.getItem(RECAP_KEY))?.[year] || {}; } catch { return {}; }
}
function saveRecap(year, data) {
  try { localStorage.setItem(RECAP_KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(RECAP_KEY) || "{}"), [year]: data })); } catch { /* nada */ }
}
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const recapTitle = (year) => (year < new Date().getFullYear() || new Date().getMonth() === 11 ? `Tu ${year} en Butaca` : `Tu ${year}, hasta ahora`);

function RecapCard({ year, onOpen }) {
  return (
    <button
      onClick={onOpen}
      aria-label={`Abrir ${recapTitle(year)}`}
      className="flex w-full items-center justify-between rounded-3xl bg-gradient-to-br from-brass/45 via-brass/15 to-mint/15 p-4 text-left ring-1 ring-brass/50 transition-transform active:scale-[.98]"
    >
      <span>
        <span className="block text-base font-extrabold tracking-tight text-snow">✨ {recapTitle(year)}</span>
        <span className="mt-0.5 block text-xs text-snow/75">tus pelis, tus series y una imagen para compartir</span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-brass" />
    </button>
  );
}

/** «Tu peli del año»: la de más nota, pero mandas tú — se puede cambiar por otra. */
function RecapPick({ label, ask, item, options, onPick }) {
  return (
    <div className="flex w-full flex-col items-center text-center">
      <p className="text-sm font-bold uppercase tracking-widest text-brass">{item ? label : ask}</p>
      {item && (
        <>
          <Poster item={item} className="mt-5 aspect-[2/3] w-[min(52vw,200px)] rounded-3xl shadow-2xl shadow-black/60 ring-1 ring-brass/40" emojiClass="text-7xl" />
          <h2 className="mt-5 line-clamp-2 text-2xl font-extrabold leading-tight tracking-tight text-snow">{item.title}</h2>
          {item.rating ? <div className="mt-2"><Stars value={item.rating} /></div> : null}
        </>
      )}
      {options.length > 0 && (
        <div className="pointer-events-auto mt-6 w-full">
          {item && <p className="text-xs text-fog">¿Fue otra? Tócala</p>}
          <div className={`mt-1 flex gap-2 overflow-x-auto p-1 no-scrollbar ${options.length < 5 ? "justify-center" : ""}`}>
            {options.map((o) => (
              <button key={o.id} onClick={() => onPick(o.id)} aria-label={`Elegir ${o.title}`} className="shrink-0 transition-transform active:scale-95">
                <Poster item={o} className={`${item ? "h-20 w-14" : "h-36 w-24"} rounded-xl ring-1 ring-line`} emojiClass="text-2xl" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function YearRecap({ recap, doubtful, onReview, onShare, onClose }) {
  useBackLayer(true, onClose);
  const { year } = recap;
  const [saved, setSaved] = useState(() => loadRecap(year));
  const [at, setAt] = useState(0);
  const [sharing, setSharing] = useState(false);
  const store = (data) => setSaved((s) => { const next = { ...s, ...data }; saveRecap(year, next); return next; });
  // la elegida por ti; si no, la de más nota; si no has puntuado ninguna, se pregunta
  const chosen = (list, id) => list.find((i) => i.id === id) || (list[0]?.rating ? list[0] : null);
  const movie = chosen(recap.bestMovies, saved.movie);
  const series = chosen(recap.bestSeries, saved.series);
  const others = (list, item) => list.filter((i) => i !== item).slice(0, 8);
  const max = recap.genres[0]?.[1] || 1;
  const big = "text-6xl font-extrabold tracking-tight text-snow";

  const pages = [
    {
      id: "portada",
      body: (
        <div className="text-center">
          <p className="text-7xl" aria-hidden>🍿</p>
          <h1 className="mt-6 text-4xl font-extrabold leading-tight tracking-tight text-snow">{recapTitle(year)}</h1>
          <p className="mt-3 text-sm text-fog">Toca para empezar</p>
          {doubtful > 0 && (
            <div className="pointer-events-auto mt-10 rounded-3xl bg-panel p-4 text-left ring-1 ring-brass/30">
              <p className="text-sm font-bold text-snow">Antes, un momento</p>
              <p className="mt-1 text-xs leading-relaxed text-fog">
                Hay {plural(doubtful, "título apuntado como visto que quizá viste", "títulos apuntados como vistos que quizá viste")} hace
                años, y ahora mismo {doubtful === 1 ? "cuenta" : "cuentan"} como de {year}. Repásalos y el resumen será el de verdad.
              </p>
              <button onClick={onReview} className="mt-3 w-full rounded-full bg-brass py-2.5 text-sm font-bold text-ink active:scale-95">Repasarlos</button>
            </div>
          )}
        </div>
      ),
    },
    !recap.total && {
      id: "vacio",
      body: <p className="text-center text-sm leading-relaxed text-fog">Aún no hay nada con fecha de {year}. Marca lo que vayas viendo y aquí saldrá tu resumen.</p>,
    },
    recap.total > 0 && {
      id: "numeros",
      body: (
        <div className="space-y-8 text-center">
          {recap.movies.length > 0 && (
            <div>
              <p className={big}>{recap.movies.length}</p>
              <p className="mt-1 text-lg font-bold text-brass">{recap.movies.length === 1 ? "peli" : "pelis"}</p>
              <p className="mt-1 text-sm text-fog">
                {plural(recap.hours, "hora", "horas")} de cine{recap.hours >= 24 ? `: más de ${plural(Math.floor(recap.hours / 24), "día entero", "días enteros")} sin levantarse de la butaca` : ""}
              </p>
            </div>
          )}
          {recap.series.length > 0 && (
            <div>
              <p className={big}>{recap.series.length}</p>
              <p className="mt-1 text-lg font-bold text-mint">{recap.series.length === 1 ? "serie terminada" : "series terminadas"}</p>
            </div>
          )}
          {recap.since && (
            <p className="text-xs text-fog/70">
              Desde el {new Date(recap.since).toLocaleDateString("es-ES", { day: "numeric", month: "long" })}, cuando empezaste con Butaca
            </p>
          )}
        </div>
      ),
    },
    recap.movies.length > 0 && {
      id: "peli",
      body: <RecapPick label="Tu peli del año" ask="¿Cuál fue tu peli del año?" item={movie} options={others(recap.bestMovies, movie)} onPick={(id) => store({ movie: id })} />,
    },
    recap.series.length > 0 && {
      id: "serie",
      body: <RecapPick label="Tu serie del año" ask="¿Cuál fue tu serie del año?" item={series} options={others(recap.bestSeries, series)} onPick={(id) => store({ series: id })} />,
    },
    recap.genres.length > 1 && {
      id: "generos",
      body: (
        <div className="w-full">
          <p className="text-center text-sm font-bold uppercase tracking-widest text-brass">Lo tuyo es</p>
          <h2 className="mt-3 text-center text-4xl font-extrabold tracking-tight text-snow">{recap.genres[0][0]}</h2>
          <div className="mt-10 space-y-4">
            {recap.genres.map(([g, n], i) => (
              <div key={g}>
                <p className="flex justify-between text-sm font-semibold text-snow"><span>{g}</span><span className="text-fog">{n}</span></p>
                <div className="mt-1.5 h-2.5 rounded-full bg-panel2">
                  <div className={`h-full rounded-full ${i ? "bg-brass/50" : "bg-brass"}`} style={{ width: `${(n / max) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
          {recap.average && <p className="mt-10 text-center text-sm text-fog">Tu nota media: <span className="font-bold text-brass">★ {recap.average}</span></p>}
        </div>
      ),
    },
    recap.worst && {
      id: "peor",
      body: (
        <div className="flex flex-col items-center text-center">
          <p className="text-sm font-bold uppercase tracking-widest text-fog">La que menos te gustó</p>
          <Poster item={recap.worst} className="mt-5 aspect-[2/3] w-[min(46vw,180px)] rotate-[-4deg] rounded-3xl opacity-80 ring-1 ring-line" emojiClass="text-7xl" />
          <h2 className="mt-7 line-clamp-2 text-2xl font-extrabold leading-tight tracking-tight text-snow">{recap.worst.title}</h2>
          <div className="mt-2"><Stars value={recap.worst.rating} /></div>
          <p className="mt-3 text-sm text-fog">Ya sabes cuál no recomendar</p>
        </div>
      ),
    },
    recap.days > 1 && {
      id: "constancia",
      body: (
        <div className="space-y-8 text-center">
          <div>
            <p className={big}>{recap.days}</p>
            <p className="mt-1 text-lg font-bold text-brass">días con Butaca</p>
          </div>
          {recap.streak > 1 && (
            <div>
              <p className={big}>{recap.streak}</p>
              <p className="mt-1 text-lg font-bold text-mint">días seguidos, tu mejor racha 🔥</p>
            </div>
          )}
          {recap.month && (
            <p className="text-sm text-fog">
              Tu mes grande fue <span className="font-bold text-snow">{MONTHS[recap.month.index]}</span>, con {recap.month.n} títulos vistos
            </p>
          )}
        </div>
      ),
    },
    recap.total > 0 && {
      id: "final",
      body: (
        <div className="w-full text-center">
          <p className="text-6xl" aria-hidden>🎬</p>
          <h2 className="mt-5 text-3xl font-extrabold tracking-tight text-snow">Y eso fue tu {year}</h2>
          <p className="mt-2 text-sm text-fog">Compártelo y que te enseñen el suyo</p>
          <div className="pointer-events-auto mt-8 space-y-3">
            <button
              disabled={sharing}
              onClick={async () => { setSharing(true); await onShare(movie, series); setSharing(false); }}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-brass py-3.5 text-sm font-bold text-ink shadow-lg shadow-brass/25 transition-transform active:scale-95 disabled:opacity-60"
            >
              <Share2 size={16} /> {sharing ? "Preparando la imagen…" : "Compartir mi año"}
            </button>
            <button onClick={onClose} className="w-full py-2 text-sm font-bold text-fog">Cerrar</button>
          </div>
        </div>
      ),
    },
  ].filter(Boolean);

  const i = Math.min(at, pages.length - 1); // tras repasar puede haber menos páginas
  const page = pages[i];
  useEffect(() => { if (page.id === "final" && !saved.seen) store({ seen: true }); }); // visto entero: deja de salir en Hoy

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-ink" role="dialog" aria-modal="true" aria-label={recapTitle(year)}>
      <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(90% 55% at 50% -8%, rgba(244,180,62,.28), transparent)" }} />
      {/* zonas de toque, por debajo del contenido que se puede pulsar */}
      <button aria-label="Anterior" disabled={i === 0} onClick={() => setAt(i - 1)} className="absolute inset-y-0 left-0 w-1/3" />
      <button aria-label="Siguiente" disabled={i === pages.length - 1} onClick={() => setAt(i + 1)} className="absolute inset-y-0 right-0 w-2/3" />

      <div className="pointer-events-none relative flex items-center gap-3 px-5 pt-[max(env(safe-area-inset-top),20px)]">
        <div className="flex flex-1 gap-1" aria-label={`Página ${i + 1} de ${pages.length}`}>
          {pages.map((p, n) => <span key={p.id} className={`h-1 flex-1 rounded-full ${n <= i ? "bg-brass" : "bg-snow/15"}`} />)}
        </div>
        <button onClick={onClose} aria-label="Cerrar resumen" className="pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full bg-white/5 text-snow active:scale-90">
          <X size={18} />
        </button>
      </div>
      <div key={page.id} className="animate-fadein pointer-events-none relative flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-8 pb-[max(env(safe-area-inset-bottom),28px)] pt-4">
        {page.body}
      </div>
    </div>
  );
}

/* ---------- pantalla: Hoy (dashboard) ---------- */

function WatchingCard({ item, onAdvance, onOpen }) {
  const isSeries = item.type === "series";
  const prog = isSeries ? seriesProgress(item) : null;
  const [pulse, setPulse] = useState(0);

  return (
    <div className="w-60 shrink-0 snap-start overflow-hidden rounded-3xl bg-panel ring-1 ring-line">
      <button onClick={onOpen} className="relative block w-full text-left">
        <Poster item={item} className="h-32 w-full" emojiClass="text-5xl" />
        {item.rewatching && (
          <span className="absolute left-2.5 top-2.5 flex items-center gap-1 rounded-full bg-black/60 px-2 py-1 text-[10px] font-bold text-brass2 backdrop-blur">
            <Repeat size={10} /> Revisionado
          </span>
        )}
        <div className="px-4 pt-3">
          <p className="truncate text-base font-bold text-snow">{item.title}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-fog">
            {isSeries ? <Tv size={12} /> : <Film size={12} />}
            {isSeries ? `${prog.seen}/${prog.total} caps · ${prog.pct}%` : [item.runtime && `${item.runtime} min`, "película"].filter(Boolean).join(" · ")}
          </p>
          {isSeries && <ProgressBar pct={prog.pct} className="mt-2.5" />}
        </div>
      </button>
      <div className="p-3">
        <button
          key={pulse}
          onClick={() => { setPulse((p) => p + 1); onAdvance(item); }}
          className="animate-pop flex w-full items-center justify-center gap-2 rounded-2xl bg-brass py-2.5 text-sm font-bold text-ink shadow-lg shadow-brass/25 transition-transform active:scale-95"
        >
          <Check size={16} strokeWidth={3} />
          {isSeries ? `${epLabel(prog.next)} vista` : "Terminada"}
        </button>
      </div>
    </div>
  );
}

function TonightRow({ item, onStart, onOpen }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-panel p-2.5 ring-1 ring-line">
      <button onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <Poster item={item} className="h-14 w-11 shrink-0 rounded-xl" emojiClass="text-xl" />
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-snow">{item.title}</p>
          <p className="truncate text-xs text-fog">
            {[lengthLabel(item), item.genre].filter(Boolean).join(" · ")}
          </p>
        </div>
      </button>
      <button
        onClick={() => onStart(item)}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brass/15 text-brass ring-1 ring-brass/30 transition-transform active:scale-90"
        aria-label={`Empezar ${item.title}`}
      >
        <Play size={16} className="ml-0.5 fill-brass" />
      </button>
    </div>
  );
}

/** La puerta del Videoclub: el rótulo de neón. */
function ClubDoor({ onOpen, className = "" }) {
  return (
    <button onClick={onOpen} aria-label="Abrir Videoclub"
      className={`flex items-center justify-between rounded-3xl bg-[radial-gradient(120%_160%_at_0%_0%,rgba(255,45,107,.3),rgba(255,45,107,.05)_60%)] p-4 ring-1 ring-[#ff5c8d]/30 transition-transform active:scale-[.98] ${className}`}
    >
      <span className="text-left">
        <span className="vc-neon block !text-[27px]" aria-hidden>Videoclub</span>
        <span className="mt-0.5 block text-xs text-fog">tus pelis y series, en la estantería</span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-[#ff8fb0]" />
    </button>
  );
}

function HomeView({ lib, streak, pausedNews, onAdvance, onStart, onOpen, onAdd, onPaused, onSurprise, onDiscover, onQuickStart, onNews, onClub, recap, drive, tour }) {
  const watching = lib.filter((i) => i.status === "watching");
  const watchlist = lib.filter((i) => i.status === "watchlist");
  // «Para esta noche»: lo que ya se puede ver (si todo está por estrenar, eso con su fecha)
  const outNow = watchlist.filter((i) => !notOutYet(i));
  const tonight = (outNow.length ? outNow : watchlist).slice(0, 6); // en el móvil se ven 4
  // las que has visto de verdad, por cuándo las viste (no por cuándo las apuntaste)
  const watched = lib.filter((i) => i.status === "watched" && seenAt(i)).sort((a, b) => seenAt(b) - seenAt(a));
  const paused = lib.filter((i) => i.status === "paused");
  const hour = new Date().getHours();
  // de madrugada nada de «buenos días»: a la 1 AM lo que hay es sesión golfa
  const greeting = hour < 6 ? "Sesión golfa" : hour < 14 ? "Buenos días" : hour < 21 ? "Buenas tardes" : "Buenas noches";

  return (
    <div className="space-y-7 pb-6">
      <header className="px-5 pt-[max(env(safe-area-inset-top),24px)]">
        <p className="flex items-center gap-2 text-sm font-semibold text-brass">
          <Popcorn size={15} /> BUTACA
        </p>
        {/* dos líneas a propósito: en móvil la frase seguida partía por donde quería */}
        <h1 className="mt-1 text-[26px] font-extrabold leading-tight tracking-tight text-snow">
          <span className="block">{greeting} 🍿</span>
          <span className="block">¿Qué toca hoy?</span>
        </h1>
        <div className="mt-4 flex gap-2 overflow-x-auto no-scrollbar">
          {streak >= 2 && (
            <span className="chip"><Flame size={13} className="text-brass" /> racha de {streak} días</span>
          )}
          <span className="chip"><Play size={13} className="text-brass" /> {watching.length} en curso</span>
          <span className="chip"><Clock3 size={13} className="text-brass" /> {watchlist.length} pendientes</span>
          <span className="chip"><Sparkles size={13} className="text-brass" /> {hoursWatched(lib)} h vistas</span>
        </div>
      </header>

      {recap && (
        <section className="px-5">
          <RecapCard {...recap} />
        </section>
      )}

      {tour && lib.length > 0 && (
        <section className="px-5">
          <div className="rounded-3xl bg-panel p-4 ring-1 ring-brass/30">
            <p className="text-sm font-bold text-snow">👋 ¿Sabes todo lo que hace Butaca?</p>
            <p className="mt-1 text-xs leading-relaxed text-fog">Por ejemplo, decirte cuándo sale cada capítulo. Cinco trucos en un minuto.</p>
            <div className="mt-3 flex gap-2">
              <button onClick={tour.open} className="rounded-full bg-brass px-4 py-2 text-xs font-bold text-ink transition-transform active:scale-95">Ver la guía</button>
              <button onClick={tour.dismiss} className="rounded-full px-3 py-2 text-xs font-semibold text-fog">Ya me la sé</button>
            </div>
          </div>
        </section>
      )}

      {/* de una en una: la invitación a la copia espera a que se vaya la de la guía (el
          aviso de que la copia falla, no) */}
      {drive && (
        <section className="px-5 empty:hidden">
          <DriveNudge count={lib.length} wait={!!tour} onOn={drive.on} onStats={drive.toStats} />
        </section>
      )}

      <section>
        <div className="mb-3 flex items-baseline justify-between px-5">
          <h2 className="text-lg font-bold text-snow">Sigues viendo</h2>
          <span className="text-xs font-medium text-fog">un toque = capítulo visto</span>
        </div>
        {lib.length === 0 && onQuickStart ? (
          <div className="mx-5 rounded-3xl border border-dashed border-brass/40 bg-brass/5 p-6 text-center">
            <span className="block text-3xl">🍿</span>
            <span className="mt-2 block text-sm font-bold text-snow">Tu butaca está lista</span>
            <span className="mt-1 block text-xs leading-relaxed text-fog">
              Empieza marcando lo que ya has visto: en un minuto tienes tu historial.
            </span>
            <button
              onClick={onQuickStart}
              className="mt-3 rounded-full bg-brass px-5 py-2.5 text-sm font-bold text-ink shadow-lg shadow-brass/25 transition-transform active:scale-95"
            >
              ✓ Marcar lo que he visto
            </button>
            <button onClick={onAdd} className="mt-2 block w-full text-xs text-fog">
              o busca un título con <span className="font-bold text-brass">[+]</span>
            </button>
            {drive && (
              <button onClick={drive.recover} className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-mint">
                <CloudDownload size={13} /> Recuperar mi copia de Google Drive
              </button>
            )}
          </div>
        ) : lib.length === 0 ? (
          <button onClick={onAdd} className="mx-5 block w-[calc(100%-2.5rem)] rounded-3xl border border-dashed border-brass/40 bg-brass/5 p-6 text-center">
            <span className="block text-3xl">🍿</span>
            <span className="mt-2 block text-sm font-bold text-snow">Tu butaca está lista</span>
            <span className="mt-1 block text-xs leading-relaxed text-fog">
              Añade tu primera peli o serie con el botón <span className="font-bold text-brass">[+]</span>,
              o baja a 🔥 Descubrir y desliza.
            </span>
          </button>
        ) : watching.length === 0 ? (
          <div className="mx-5 rounded-3xl border border-dashed border-line p-6 text-center text-sm text-fog">
            Nada en curso. Elige algo de tu lista 👇
          </div>
        ) : (
          <div className="flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 pb-1 no-scrollbar">
            {watching.map((it) => (
              <WatchingCard key={it.id} item={it} onAdvance={onAdvance} onOpen={() => onOpen(it.id)} />
            ))}
          </div>
        )}
        {paused.length > 0 && (
          <button
            onClick={onPaused}
            className="mx-5 mt-3 flex items-center gap-2 rounded-full bg-panel px-3.5 py-2 text-xs font-semibold text-fog ring-1 ring-line transition-colors active:scale-95"
          >
            <Pause size={12} className="text-brass" />
            {paused.length === 1 ? "1 serie en pausa" : `${paused.length} series en pausa`}
            {pausedNews > 0
              ? <span className="font-bold text-mint">· ¡{pausedNews} con episodios nuevos!</span>
              : " · esperando temporada"}
            <ChevronRight size={13} />
          </button>
        )}
      </section>

      {/* tres puertas en dos filas: apiladas echaban «Para esta noche» fuera de la pantalla.
          Hoy es para decidir qué ver, no un menú: aquí no cabe una cuarta. */}
      <section className={`grid gap-2.5 px-5 tab:gap-3 ${onNews ? "grid-cols-2" : ""} ${onNews && onClub ? "tab:grid-cols-3" : ""}`}>
        <button
          onClick={onDiscover}
          className="rounded-3xl bg-gradient-to-r from-brass/20 to-brass/5 px-3.5 py-4 text-left ring-1 ring-brass/30 transition-transform active:scale-[.98] tab:px-4"
        >
          <span className="block whitespace-nowrap text-base max-[359px]:text-sm font-extrabold tracking-tight text-snow">🔥 Descubrir</span>
          <span className="mt-0.5 block text-xs text-fog">desliza y decide</span>
        </button>
        {onNews && (
          <button
            onClick={onNews}
            aria-label="Abrir Novedades"
            className="rounded-3xl bg-gradient-to-r from-mint/15 to-mint/5 px-3.5 py-4 text-left ring-1 ring-mint/25 transition-transform active:scale-[.98] tab:px-4"
          >
            <span className="block whitespace-nowrap text-base max-[359px]:text-sm font-extrabold tracking-tight text-snow">🗓️ Novedades</span>
            <span className="mt-0.5 block text-xs text-fog">estrenos y capítulos</span>
          </button>
        )}
        {onClub && <ClubDoor onOpen={onClub} className={onNews ? "col-span-2 tab:col-span-1" : ""} />}
      </section>

      <section className="px-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold text-snow">Para esta noche</h2>
          <button
            onClick={onSurprise}
            className="flex items-center gap-1.5 rounded-full bg-brass/15 px-3 py-1.5 text-xs font-bold text-brass ring-1 ring-brass/30 transition-transform active:scale-95"
          >
            <Dices size={13} /> Sorpréndeme
          </button>
        </div>
        <div className="grid grid-cols-1 gap-2.5 tab:grid-cols-2">
          {tonight.map((it, i) => (
            <div key={it.id} className={i > 3 ? "hidden tab:block" : undefined}>
              <TonightRow item={it} onStart={onStart} onOpen={() => onOpen(it.id)} />
            </div>
          ))}
          {watchlist.length === 0 && (
            <button onClick={onAdd} className="w-full rounded-3xl border border-dashed border-line p-6 text-center text-sm text-fog">
              Tu watchlist está vacía. Toca para añadir algo ✨
            </button>
          )}
        </div>
      </section>

      {watched.length > 0 && (
        <section className="px-5">
          <h2 className="mb-3 text-lg font-bold text-snow">Últimas vistas</h2>
          <div className="flex gap-3 overflow-x-auto no-scrollbar">
            {watched.slice(0, 12).map((it, i) => (
              <button key={it.id} onClick={() => onOpen(it.id)} className={`w-20 shrink-0 text-left tab:w-28 ${i > 7 ? "hidden tab:block" : ""}`}>
                <Poster item={it} className="h-28 w-20 rounded-2xl ring-1 ring-line tab:h-40 tab:w-28" emojiClass="text-2xl" />
                <p className="mt-1.5 truncate text-[11px] font-semibold text-fog">{it.title}</p>
                {it.rating ? <Stars value={it.rating} /> : null}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/** Listas largas por tramos: pinta 60 y añade más al acercarse al final. Con 3.500
    «No me interesa», abrir la pestaña congelaba el móvil varios segundos. */
function useChunks(total, key, step = 60) {
  const [st, setSt] = useState({ key, n: step });
  const n = st.key === key ? st.n : step; // otra pestaña, orden o filtro: desde el principio
  const end = useRef(null);
  useEffect(() => {
    if (n >= total || !end.current) return undefined;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setSt({ key, n: n + step }), { rootMargin: "1200px" });
    io.observe(end.current);
    return () => io.disconnect();
  }, [n, total, key, step]);
  return [n, n < total ? <div ref={end} className="h-10" aria-hidden data-testid="more" /> : null];
}

/* ---------- ponerles nota seguidas ----------
   En los primeros pasos se marcan de golpe 10 o 20 vistas, y para puntuarlas había que
   abrirlas de una en una (lo vio el usuario). Sale al terminar de marcar, y desde
   «Vistas» para las que se quedaron sin nota. Cada toque se guarda al momento. */
function RateMany({ items, onRate, onClose }) {
  useBackLayer(true, onClose);
  const done = items.filter((i) => i.rating).length;
  const [limit, more] = useChunks(items.length, "nota", 40);
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-ink" role="dialog" aria-modal="true" aria-label="Poner nota">
      <header className="mx-auto w-full max-w-md px-5 pt-[max(env(safe-area-inset-top),20px)] tab:max-w-4xl">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[24px] font-extrabold leading-tight tracking-tight text-snow">¿Qué nota les pones?</h2>
          <button onClick={onClose} className="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold text-fog ring-1 ring-line active:scale-95">
            {done ? "Listo" : "Ahora no"}
          </button>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-fog">
          Toca las estrellas. Las que no recuerdes, déjalas: podrás hacerlo luego en <span className="text-snow">Vistas</span>.
        </p>
      </header>
      <div className="mx-auto mt-4 grid min-h-0 w-full max-w-md flex-1 grid-cols-1 content-start gap-2 overflow-y-auto px-5 pb-4 tab:max-w-4xl tab:grid-cols-2">
        {items.slice(0, limit).map((it) => (
          <div key={it.id} className="flex items-center gap-3 rounded-2xl bg-panel p-2.5 ring-1 ring-line">
            <Poster item={it} className="h-20 w-14 shrink-0 rounded-xl" emojiClass="text-2xl" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-snow">{it.title}</p>
              <p className="text-[11px] text-fog">{it.type === "movie" ? "Peli" : "Serie"}{it.year ? ` · ${it.year}` : ""}</p>
              <div className="-ml-1.5 mt-0.5 flex" role="group" aria-label={`Nota de ${it.title}`}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    onClick={() => onRate(it, it.rating === n ? undefined : n)} // repetir la misma la quita
                    aria-label={`${it.title}: ${n} ${n === 1 ? "estrella" : "estrellas"}`}
                    aria-pressed={it.rating === n}
                    className="flex h-10 w-10 items-center justify-center transition-transform active:scale-90"
                  >
                    <Star size={27} className={n <= (it.rating || 0) ? "fill-brass text-brass" : "text-fog/40"} />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ))}
        {more}
      </div>
      <div className="border-t border-line bg-ink/95">
        <div className="mx-auto w-full max-w-md px-5 pb-[max(env(safe-area-inset-bottom),14px)] pt-3 tab:max-w-4xl">
          <button onClick={onClose} className="w-full rounded-full bg-brass py-3.5 text-sm font-bold text-ink shadow-lg shadow-brass/25 transition-transform active:scale-95">
            {done ? `Listo · ${done} de ${items.length} con nota` : "Seguir sin poner nota"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- pantalla: biblioteca (Pelis / Series) ---------- */

function LibraryView({ lib, type, tab, updates, onTab, onOpen, onAdvance, onResume, onRateMany, onClub }) {
  const [sort, setSort] = useState("added");
  const [genreF, setGenreF] = useState("all");
  const [starF, setStarF] = useState("all"); // "all" | 1–5 | "none"
  useEffect(() => setStarF("all"), [tab, type]); // el filtro de nota es de cada pestaña
  const items = lib.filter((i) => i.type === type);
  const byStatus = (s) => items.filter((i) => i.status === s);
  const genres = [...new Set(
    items.flatMap((i) => (i.genre || "").split("·").map((g) => g.trim()).filter(Boolean))
  )].sort((a, b) => a.localeCompare(b, "es"));
  const inTab = byStatus(tab);
  // estrellas: «Mejores/Peores» y la fila «Nota» solo donde hay algo puntuado
  const starCount = (n) => inTab.filter((i) => (n === "none" ? !i.rating : i.rating === n)).length;
  const hasRatings = inTab.some((i) => i.rating);
  const sortKey = SORTS[sort].rated && !hasRatings ? "added" : sort;
  const shown = [...inTab]
    .filter((i) => genreF === "all" || (i.genre || "").includes(genreF))
    .filter((i) => starF === "all" || (starF === "none" ? !i.rating : i.rating === starF))
    .sort(SORTS[sortKey].fn);
  const isSeries = type === "series";
  // en Vistas, por reciente: primero las que has visto (por fecha) y luego las «de antes»
  const split = tab === "watched" && sortKey === "added";
  const recent = split ? shown.filter(seenAt).sort((a, b) => seenAt(b) - seenAt(a)) : shown;
  const before = split ? shown.filter((i) => !seenAt(i)) : [];
  const [limit, more] = useChunks(shown.length, `${type}|${tab}|${sortKey}|${genreF}|${starF}`);
  const groups = [
    { list: recent.slice(0, limit) },
    { title: recent.length ? "De antes" : "", total: before.length, list: before.slice(0, Math.max(0, limit - recent.length)) },
  ].filter((g) => g.list.length);

  return (
    <div className="px-5 pb-6 pt-[max(env(safe-area-inset-top),24px)]">
      <div className="flex items-center justify-between gap-3">
        <h1 className="flex items-center gap-2.5 text-[26px] font-extrabold tracking-tight text-snow">
          {isSeries ? <Tv className="text-brass" size={24} /> : <Clapperboard className="text-brass" size={24} />}
          {isSeries ? "Series" : "Películas"}
        </h1>
        {items.length > 0 && (
          <button onClick={onClub} aria-label="Verlas en el Videoclub"
            className="flex h-11 items-center rounded-full bg-[#ff2d6b]/12 px-4 ring-1 ring-[#ff5c8d]/30 transition-transform active:scale-95">
            <span className="vc-neon !text-[21px]" aria-hidden>Videoclub</span>
          </button>
        )}
      </div>

      <div className="-mx-5 mt-4 flex gap-2 overflow-x-auto px-5 no-scrollbar">
        {STATUSES_FOR[type].map((s) => (
          <button
            key={s}
            onClick={() => onTab(s)}
            className={`shrink-0 rounded-full px-3.5 py-2 text-sm font-bold transition-colors active:scale-95 ${
              tab === s ? "bg-brass text-ink shadow-lg shadow-brass/20" : "bg-panel text-fog ring-1 ring-line"
            }`}
          >
            {STATUS[s].label}
            <span className={`ml-1.5 text-xs ${tab === s ? "text-ink/60" : "text-fog/60"}`}>
              {byStatus(s).length}
            </span>
          </button>
        ))}
      </div>

      <div className="-mx-5 mt-3 flex items-center gap-1.5 overflow-x-auto px-5 no-scrollbar">
        <span className="mr-0.5 shrink-0 text-[10px] font-bold uppercase tracking-wide text-fog/60">Ordenar</span>
        {Object.entries(SORTS).filter(([, s]) => !s.rated || hasRatings).map(([k, s]) => (
          <button
            key={k}
            onClick={() => setSort(k)}
            className={`flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors ${
              sortKey === k ? "bg-brass/15 text-brass ring-1 ring-brass/30" : "text-fog"
            }`}
          >
            <s.icon size={11} /> {s.label}
          </button>
        ))}
      </div>

      {genres.length >= 2 && (
        <div className="-mx-5 mt-2 flex items-center gap-1.5 overflow-x-auto px-5 no-scrollbar">
          <span className="mr-0.5 shrink-0 text-[10px] font-bold uppercase tracking-wide text-fog/60">Género</span>
          {["all", ...genres].map((g) => (
            <button
              key={g}
              onClick={() => setGenreF(g)}
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors ${
                genreF === g ? "bg-brass/15 text-brass ring-1 ring-brass/30" : "text-fog"
              }`}
            >
              {g === "all" ? "Todos" : g}
            </button>
          ))}
        </div>
      )}

      {hasRatings && (
        <div className="-mx-5 mt-2 flex items-center gap-1.5 overflow-x-auto px-5 no-scrollbar">
          <span className="mr-0.5 shrink-0 text-[10px] font-bold uppercase tracking-wide text-fog/60">Nota</span>
          {["all", 5, 4, 3, 2, 1, "none"].filter((n) => n === "all" || starCount(n) > 0).map((n) => (
            <button
              key={n}
              onClick={() => setStarF(n)}
              aria-label={`Nota: ${n === "all" ? "todas" : n === "none" ? "sin nota" : `${n} ${n === 1 ? "estrella" : "estrellas"}`}`}
              aria-pressed={starF === n}
              className={`flex shrink-0 items-center gap-0.5 rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors ${
                starF === n ? "bg-brass/15 text-brass ring-1 ring-brass/30" : "text-fog"
              }`}
            >
              {n === "all" ? "Todas" : n === "none" ? "Sin nota" : <><Star size={10} className="fill-current" />{n}</>}
            </button>
          ))}
        </div>
      )}

      {tab === "watched" && starCount("none") > 1 && (
        <button
          onClick={() => onRateMany(inTab.filter((i) => !i.rating))}
          className="mt-3 flex w-full items-center gap-2 rounded-2xl bg-brass/10 px-3.5 py-2.5 text-left text-xs font-semibold text-brass2 ring-1 ring-brass/20 transition-transform active:scale-[.98]"
        >
          <Star size={14} className="shrink-0" /> {starCount("none")} sin nota
          <span className="ml-auto flex items-center gap-0.5 font-bold text-brass">Ponérsela <ChevronRight size={14} /></span>
        </button>
      )}

      {shown.length === 0 ? (
        <div className="mt-10 text-center text-sm text-fog">
          {inTab.length
            ? "Ninguna con estos filtros."
            : <>Nada por aquí todavía. Añade títulos con el botón <span className="font-bold text-brass">+</span></>}
        </div>
      ) : (
        groups.map((g) => (
        <section key={g.title || "all"} aria-label={g.title || undefined}>
        {g.title && (
          <div className="mt-7 flex items-baseline justify-between">
            <h2 className="text-base font-bold text-snow">{g.title}</h2>
            <span className="text-[11px] text-fog/60">ya las habías visto · {g.total}</span>
          </div>
        )}
        <div className="mt-4 grid grid-cols-3 gap-3 tab:grid-cols-5 tab:gap-4 wide:grid-cols-7">
          {g.list.map((it) => {
            const prog = isSeries ? seriesProgress(it) : null;
            const left = lastSeenLabel(it);
            return (
              <div key={it.id} className="group relative">
                <button onClick={() => onOpen(it.id)} className="block w-full text-left transition-transform active:scale-95">
                  <div className="relative overflow-hidden rounded-2xl ring-1 ring-line">
                    <Poster item={it} className="aspect-[2/3] w-full" emojiClass="text-3xl" />
                    {(it.rewatches || it.rewatching) && (
                      <span className="absolute left-1.5 top-1.5 flex items-center gap-0.5 rounded-full bg-black/60 px-1.5 py-0.5 text-[9px] font-bold text-brass2 backdrop-blur">
                        <Repeat size={9} /> ×{(it.rewatches || 0) + 1}
                      </span>
                    )}
                    {isSeries && tab === "watching" && (
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-2 pt-5">
                        <p className="text-[10px] font-bold text-brass2">{epLabel(prog.next)} siguiente</p>
                        <ProgressBar pct={prog.pct} className="mt-1 h-1" />
                      </div>
                    )}
                    {tab === "paused" && (
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-2 pt-5">
                        <p className={`text-[10px] font-bold ${updates[posterKey(it)] ? "text-mint" : "text-snow/90"}`}>
                          {updates[posterKey(it)]
                            ? "🎉 ¡Episodios nuevos!"
                            : prog.next ? `Al día · sigue ${epLabel(prog.next)}` : "Esperando temporada"}
                        </p>
                      </div>
                    )}
                    {tab === "dropped" && isSeries && (
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-2 pt-5">
                        <p className="text-[10px] font-bold text-snow/90">
                          {left ? `La dejaste en ${left}` : "Sin empezar"}
                        </p>
                      </div>
                    )}
                  </div>
                  <p className="mt-1.5 truncate text-xs font-bold text-snow">{it.title}</p>
                  <p className="truncate text-[10px] text-fog">
                    {it.year}{it.type === "movie" && sort === "duration" ? (it.runtime ? ` · ${it.runtime} min` : "")
                      : tab === "watched" && seenAt(it) ? ` · vista ${seenShort(it)}` : ""}
                  </p>
                </button>
                {tab === "watched" && it.rating ? (
                  <div className="mt-0.5"><Stars value={it.rating} /></div>
                ) : null}
                {tab === "watching" && (
                  <button
                    onClick={() => onAdvance(it)}
                    aria-label={isSeries ? `Marcar ${epLabel(prog.next)} de ${it.title}` : `Terminar ${it.title}`}
                    className="absolute -right-1.5 -top-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-brass text-ink shadow-lg shadow-black/40 ring-2 ring-ink transition-transform active:scale-90"
                  >
                    <Check size={15} strokeWidth={3.5} />
                  </button>
                )}
                {tab === "paused" && (
                  <button
                    onClick={() => onResume(it)}
                    aria-label={`Reanudar ${it.title}`}
                    className="absolute -right-1.5 -top-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-brass text-ink shadow-lg shadow-black/40 ring-2 ring-ink transition-transform active:scale-90"
                  >
                    <Play size={14} className="ml-0.5 fill-ink" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        </section>
        ))
      )}
      {more}
    </div>
  );
}

/* ---------- ficha (bottom sheet) ---------- */

/* «Vista el 23 de diciembre de 2026 · Cambiar»: hoy, hace tiempo u otra fecha. */
function SeenRow({ item, onSeen }) {
  const [edit, setEdit] = useState(false);
  const at = seenAt(item);
  const pick = (when) => { onSeen(item, when); setEdit(false); };
  const chip = "rounded-full bg-white/5 px-3 py-1.5 text-xs font-bold text-snow ring-1 ring-line active:scale-95";
  return (
    <div className="rounded-2xl bg-panel2 p-4 ring-1 ring-line">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-snow">
          <CalendarDays size={14} className="shrink-0 text-brass" />
          {at ? `Vista el ${new Date(at).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })}` : "Vista hace tiempo"}
        </p>
        <button onClick={() => setEdit(!edit)} aria-label="Cambiar cuándo la viste" className="shrink-0 text-xs font-bold text-brass">
          {edit ? "Cerrar" : "Cambiar"}
        </button>
      </div>
      {edit && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button onClick={() => pick("now")} className={chip}>Hoy</button>
          <button onClick={() => pick("past")} className={chip}>Hace tiempo</button>
          <input
            type="date"
            aria-label="Otra fecha"
            max={dayStr()}
            defaultValue={at ? dayStr(new Date(at)) : ""}
            // al mediodía: así ningún cambio de hora la mueve de día
            onChange={(e) => {
              const [y, m, d] = e.target.value.split("-").map(Number);
              if (y > 1900 && e.target.value <= dayStr()) onSeen(item, new Date(y, m - 1, d, 12).getTime());
            }}
            className={`${chip} [color-scheme:dark]`}
          />
        </div>
      )}
    </div>
  );
}

/* Opiniones en la ficha: reseñas en español de usuarios de TMDB (llegan con los
   extras, ver fetchExtras) y, siempre, el salto a FilmAffinity, que es donde más
   opiniones en español hay. */
function Reviews({ item, reviews }) {
  const [open, setOpen] = useState(null); // índice de la reseña desplegada
  const filmaffinity = `https://www.filmaffinity.com/${filmaffinityEdition()}/search.php?stext=${encodeURIComponent(item.title)}`;
  return (
    <section aria-label="Opiniones">
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="text-base font-bold text-snow">Opiniones</h3>
        <span className="text-[11px] text-fog/60">en español · usuarios de TMDB</span>
      </div>
      {reviews.length > 0 ? (
        <div className="space-y-2">
          {reviews.map((r, i) => (
            <article key={i} className="rounded-2xl bg-panel2 p-3.5 ring-1 ring-line">
              <p className="flex flex-wrap items-center gap-x-1.5 text-xs font-semibold text-snow">
                {r.author}
                {r.rating != null && <span className="font-bold text-brass">★ {r.rating}/10</span>}
                {r.date && (
                  <span className="font-normal text-fog/60">
                    · {new Date(r.date).toLocaleDateString("es-ES", { month: "short", year: "numeric" })}
                  </span>
                )}
              </p>
              <p className={`mt-1.5 whitespace-pre-line text-xs leading-relaxed text-fog ${open === i ? "" : "line-clamp-4"}`}>
                {r.text}
              </p>
              {r.text.length > 220 && (
                <button onClick={() => setOpen(open === i ? null : i)} className="mt-1 text-xs font-bold text-brass">
                  {open === i ? "Leer menos" : "Leer más"}
                </button>
              )}
            </article>
          ))}
        </div>
      ) : (
        <p className="text-xs leading-relaxed text-fog">Aún nadie ha escrito una opinión en español en TMDB.</p>
      )}
      <a href={filmaffinity} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-brass">
        Más críticas en FilmAffinity ↗
      </a>
    </section>
  );
}

const SCOPE_TEXT = {
  all: "Te aviso de cada capítulo nuevo",
  back: "Te aviso si vuelve con otra temporada",
  premiere: "Te aviso cuando se estrene",
  none: "Sin avisos de esta serie",
};

/** Marca de que un texto no está en español (TMDB no lo tiene traducido). */
const InEnglish = () => <span className="mr-1.5 inline-block rounded-full bg-white/5 px-2 text-[10px] font-bold uppercase leading-5 tracking-wide text-fog/80 ring-1 ring-line">en inglés</span>;

/** «Próximo capítulo: T2·E4 · Mañana», a la vista al abrir una serie. */
function EpisodeNews({ air }) {
  const today = dayFromToday(0);
  // (si el «próximo» guardado ya ha salido, es el último)
  const next = air.next?.air >= today ? air.next : null;
  const last = next ? null : air.next || air.last;
  const ep = next || last;
  if (!ep) return null;
  const near = ep.air >= dayFromToday(-6) && ep.air <= dayFromToday(6);
  const when = near ? whenLabel(ep.air) : longDate(ep.air);
  return (
    <p className={`flex items-start gap-1.5 text-xs leading-relaxed ${next ? "font-semibold text-mint" : "text-fog"}`} data-testid="episode-news">
      <CalendarDays size={13} className="mt-0.5 shrink-0" />
      <span>
        {next ? "Próximo capítulo" : "Último capítulo"}: <span className="font-bold text-snow">T{ep.s}·E{ep.e}</span> · {when}
        {last && (air.ended ? " · serie terminada" : " · lo siguiente, aún sin fecha")}
      </span>
    </p>
  );
}

function DetailSheet({ item, preview = false, alerts, extras, update, onApplyUpdate, onNote, onShare, onClose, onSetStatus, onSetEpisode, onEpisodeDate, onAdvance, onRate, onSeen, onRewatch, onRemove }) {
  const isSeries = item.type === "series";
  const prog = isSeries ? seriesProgress(item) : null;
  const left = lastSeenLabel(item);
  const [showTrailer, setShowTrailer] = useState(false);
  useBackLayer(true, onClose);                                  // «atrás» cierra la ficha…
  useBackLayer(showTrailer, () => setShowTrailer(false));       // …o antes el tráiler
  const trailerKey = extras?.trailer?.match(/[?&]v=([\w-]+)/)?.[1];
  // toque largo sobre un episodio = fecha de emisión (el corto marca visto).
  // La fecha se muestra ARRIBA, sobre el póster: abajo el dedo la tapa.
  const lpTimer = useRef(null);
  const lpFired = useRef(false);
  const [epDate, setEpDate] = useState(null); // {msg, key}
  const epDateTimer = useRef(null);
  const pressEp = (si, n) => {
    lpFired.current = false;
    lpTimer.current = setTimeout(() => {
      lpFired.current = true;
      Promise.resolve(onEpisodeDate?.(item, si, n)).then((msg) => {
        if (!msg) return;
        clearTimeout(epDateTimer.current);
        setEpDate({ msg, key: Date.now() });
        epDateTimer.current = setTimeout(() => setEpDate(null), 7000);
      });
    }, 500);
  };
  const releaseEp = () => clearTimeout(lpTimer.current);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center tab:items-center" role="dialog" aria-modal="true">
      <button className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-fadein" onClick={onClose} aria-label="Cerrar" />
      <div className="animate-sheet relative max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-panel ring-1 ring-line tab:max-w-2xl tab:rounded-[28px]">
        <div className="sticky top-0 z-10">
          {/* en tablet, el cartel entero a un lado y de fondo él mismo, desenfocado: estirado
              a todo el ancho se veía borroso y solo un trozo */}
          <div className="overflow-hidden">
            <Poster item={item} className="h-36 w-full tab:h-56 tab:scale-110 tab:opacity-50 tab:blur-2xl" emojiClass="text-6xl" />
          </div>
          <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-panel to-transparent tab:h-28" />
          <Poster item={item} className="hidden tab:absolute tab:bottom-3 tab:left-5 tab:flex tab:h-44 tab:w-[7.35rem] tab:rounded-2xl tab:shadow-2xl tab:shadow-black/60 tab:ring-1 tab:ring-line" emojiClass="text-5xl" />
          <button
            onClick={onClose}
            className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-snow backdrop-blur transition-transform active:scale-90"
            aria-label="Cerrar ficha"
          >
            <X size={18} />
          </button>
          <div className="absolute inset-x-5 bottom-2 tab:bottom-4 tab:left-[9.6rem]">
            <h2 className="text-2xl font-extrabold tab:text-3xl tracking-tight text-snow drop-shadow">{item.title}</h2>
          </div>
          {epDate && (
            <p key={epDate.key} className="animate-fadein absolute left-4 right-16 top-4 rounded-2xl bg-black/75 tab:left-[9.6rem] px-3.5 py-2.5 text-xs font-bold leading-snug text-snow ring-1 ring-brass/40 backdrop-blur">
              {epDate.msg}
            </p>
          )}
        </div>

        <div className="space-y-5 px-5 pb-8 pt-3">
          <p className="flex items-center gap-1.5 text-sm text-fog">
            {isSeries ? <Tv size={14} /> : <Film size={14} />}
            {item.year} · {item.genre}{item.runtime ? ` · ${item.runtime} min` : ""}
            {item.tmdbRating ? <span className="font-semibold text-brass2"> · ★ {item.tmdbRating} en TMDB</span> : ""}
          </p>

          {item.released && longDate(item.released) && (
            Date.parse(item.released) > Date.now() ? (
              <p className="flex items-center gap-1.5 text-xs font-semibold text-brass2">
                <CalendarDays size={13} /> Se estrena el {longDate(item.released)}
              </p>
            ) : (
              <p className="flex items-center gap-1.5 text-xs text-fog">
                <CalendarDays size={13} className="text-brass" /> Estreno: {longDate(item.released)}
              </p>
            )
          )}

          {isSeries && extras?.air && <EpisodeNews air={extras.air} />}

          {(item.synopsis || extras?.synopsis) && (
            <p className="text-sm leading-relaxed text-fog">
              {(item.synopsis ? item.synopsisEn : extras.synopsisEn) && <InEnglish />}{item.synopsis || extras.synopsis}
            </p>
          )}

          {(extras?.director || extras?.cast?.length > 0) && (
            <div className="space-y-1 text-xs leading-relaxed text-fog">
              {extras.director && (
                <p><span className="font-semibold text-snow">{isSeries ? "Creada por" : "Dirección"}:</span> {extras.director}</p>
              )}
              {extras.cast?.length > 0 && (
                <p><span className="font-semibold text-snow">Reparto:</span> {extras.cast.join(", ")}</p>
              )}
            </div>
          )}

          {(extras?.providers?.length > 0 || extras?.also?.providers.length > 0) && (
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-fog">
              {[["", extras.providers], [extras.also?.code, extras.also?.providers]].filter(([, l]) => l?.length).map(([code, l]) => (
                <span key={code} className="flex w-full flex-wrap items-center gap-1.5">
                  <Clapperboard size={13} className="shrink-0 text-brass" /> En streaming{code ? ` en ${countryName(code)}` : ""}:
                  {l.map((n) => (
                    <span key={n} className="rounded-full bg-panel2 px-2.5 py-1 font-semibold text-snow ring-1 ring-line">{n}</span>
                  ))}
                </span>
              ))}
              <a href="https://www.justwatch.com/" target="_blank" rel="noreferrer" className="ml-0.5 inline-flex items-center gap-1 text-fog/50">
                <span>· datos de</span>
                <img src={JUSTWATCH_LOGO} alt="JustWatch" className="h-3 w-auto" />
              </a>
            </p>
          )}

          {trailerKey && (
            <button
              onClick={() => setShowTrailer(true)}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-panel2 py-3 text-sm font-bold text-snow ring-1 ring-line transition-transform active:scale-[.97]"
            >
              <Play size={16} className="fill-brass text-brass" /> Ver tráiler
            </button>
          )}

          {showTrailer && (
            <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 p-4" role="dialog" aria-modal="true">
              <button className="absolute inset-0 bg-black/90 animate-fadein" onClick={() => setShowTrailer(false)} aria-label="Cerrar tráiler" />
              <div className="relative aspect-video w-full max-w-md tab:max-w-3xl overflow-hidden rounded-2xl bg-black ring-1 ring-line shadow-2xl shadow-black">
                <iframe
                  src={`https://www.youtube-nocookie.com/embed/${trailerKey}?autoplay=1&rel=0&hl=es`}
                  title={`Tráiler de ${item.title}`}
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                  className="h-full w-full"
                />
              </div>
              <div className="relative flex items-center gap-4">
                <button
                  onClick={() => setShowTrailer(false)}
                  className="rounded-full bg-panel2 px-4 py-2 text-xs font-bold text-snow ring-1 ring-line transition-transform active:scale-95"
                >
                  ✕ Cerrar
                </button>
                {/* algunos tráilers bloquean el embebido: escape a YouTube */}
                <a href={extras.trailer} target="_blank" rel="noreferrer" className="text-xs font-semibold text-fog underline-offset-2 hover:underline">
                  Abrir en YouTube ↗
                </a>
              </div>
            </div>
          )}

          {preview && (
            <p className="flex items-center gap-2 rounded-2xl bg-brass/10 p-3.5 text-xs font-semibold leading-relaxed text-brass2 ring-1 ring-brass/25">
              <Plus size={14} className="shrink-0" />
              Aún no está en tu videoteca: elige un estado{isSeries ? " o toca el último capítulo que viste" : ""} y se guarda sola.
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            {STATUSES_FOR[item.type].map((s) => {
              const Icon = STATUS[s].icon;
              const active = item.status === s;
              return (
                <button
                  key={s}
                  onClick={() => onSetStatus(item, s)}
                  className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition-all duration-150 active:scale-95 ${
                    active ? "bg-brass text-ink shadow-lg shadow-brass/20" : "bg-panel2 text-fog ring-1 ring-line"
                  }`}
                >
                  <Icon size={13} /> {STATUS[s].single}
                </button>
              );
            })}
          </div>

          {update && !preview && (
            <button
              onClick={() => onApplyUpdate(item)}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-mint/10 p-3.5 text-sm font-bold text-mint ring-1 ring-mint/30 transition-transform active:scale-[.97]"
            >
              🎉 Hay episodios nuevos — actualizar temporadas
            </button>
          )}

          {item.status === "paused" && (
            <p className="flex items-center gap-2 rounded-2xl bg-panel2 p-3.5 text-xs leading-relaxed text-fog ring-1 ring-line">
              <Pause size={14} className="shrink-0 text-brass" />
              {prog?.next
                ? `En pausa: te quedaste en ${left || "el principio"}. Cuando quieras, reanuda con ▶.`
                : "Al día. Esperando nueva temporada — reanúdala cuando se estrene."}
            </p>
          )}

          {item.status === "dropped" && (
            <p className="flex items-center gap-2 rounded-2xl bg-panel2 p-3.5 text-xs leading-relaxed text-fog ring-1 ring-line">
              <Ban size={14} className="shrink-0 text-fog" />
              {isSeries
                ? `Abandonada${left ? ` en ${left}` : " sin empezar"}. Queda registrada para no volver a picar.`
                : "Abandonada. Queda registrada para no volver a picar."}
            </p>
          )}

          {item.status === "skipped" && (
            <p className="flex items-center gap-2 rounded-2xl bg-panel2 p-3.5 text-xs leading-relaxed text-fog ring-1 ring-line">
              <ThumbsDown size={14} className="shrink-0 text-fog" />
              No te interesa: no volverá a aparecer en Descubrir ni como sugerencia. Puedes cambiar el estado cuando quieras.
            </p>
          )}

          {item.status === "watched" && (
            <div className="flex items-center justify-between rounded-2xl bg-panel2 p-4 ring-1 ring-line">
              <p className="text-sm font-semibold text-snow">Tu nota</p>
              <Stars value={item.rating || 0} onChange={(n) => onRate(item, n)} />
            </div>
          )}

          {item.status === "watched" && onSeen && <SeenRow item={item} onSeen={onSeen} />}

          {item.status === "watched" && (
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-panel2 p-4 ring-1 ring-line">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-semibold text-snow">
                  <Repeat size={14} className="text-brass" /> Revisionados
                </p>
                <p className="mt-0.5 text-xs text-fog">
                  {item.rewatches ? `Vista ${item.rewatches + 1} veces` : "Vista 1 vez"}
                </p>
              </div>
              <button
                onClick={() => onRewatch(item)}
                className="shrink-0 rounded-full bg-brass/15 px-3.5 py-2 text-xs font-bold text-brass ring-1 ring-brass/30 transition-transform active:scale-95"
              >
                {isSeries ? "▶ Volver a empezar" : "+1 vista otra vez"}
              </button>
            </div>
          )}

          {item.rewatching && (
            <p className="flex items-center gap-2 rounded-2xl bg-brass/10 p-3.5 text-xs font-semibold text-brass2 ring-1 ring-brass/25">
              <Repeat size={14} className="shrink-0" />
              Revisionado nº{(item.rewatches || 0) + 1} en curso — tu historial de «vista» se conserva.
            </p>
          )}

          {alerts?.on && !preview && isSeries && item.tmdbId && !["dropped", "skipped"].includes(item.status) && (
            <div className="flex items-center justify-between rounded-2xl bg-panel2 py-1 pl-3.5 pr-1.5 ring-1 ring-line">
              <p className="text-xs font-semibold text-snow">{SCOPE_TEXT[alertScope(item)]}</p>
              <BellButton
                title={item.title}
                on={alertScope(item) !== "none"}
                onToggle={() => alerts.set(item, alertScope(item) === "none")}
              />
            </div>
          )}

          {["watched", "watching", "paused", "watchlist"].includes(item.status) && !preview && (
            <button
              onClick={() => onShare(item)}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-panel2 py-3 text-sm font-bold text-snow ring-1 ring-line transition-transform active:scale-[.97]"
            >
              <Share2 size={16} className="text-brass" /> Compartir tarjeta
            </button>
          )}

          {!preview && (
            <div className="rounded-2xl bg-panel2 p-3.5 ring-1 ring-line">
              <p className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-snow">
                <StickyNote size={14} className="text-brass" /> Nota privada
              </p>
              <textarea
                value={item.note || ""}
                onChange={(e) => onNote(item, e.target.value)}
                placeholder="Solo para ti: «verla con María», «el final se explica en…»"
                rows={2}
                className="w-full resize-none bg-transparent text-sm leading-relaxed text-snow outline-none placeholder:text-fog/50"
              />
            </div>
          )}

          {isSeries && (
            <>
              {prog.next && (item.status === "watching" || item.status === "paused") && (
                <button
                  onClick={() => onAdvance(item)}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-brass py-3.5 text-base font-bold text-ink shadow-lg shadow-brass/25 transition-transform active:scale-[.97]"
                >
                  <Check size={18} strokeWidth={3} /> Marcar {epLabel(prog.next)} como vista
                </button>
              )}

              <div>
                <div className="mb-2 flex items-baseline justify-between">
                  <h3 className="text-base font-bold text-snow">Temporadas</h3>
                  <span className="text-xs text-fog">{prog.seen}/{prog.total} capítulos</span>
                </div>
                <p className="mb-3 text-xs leading-relaxed text-fog">
                  <span className="font-semibold text-snow">Toca</span> el último que has visto ·{" "}
                  <span className="font-semibold text-snow">mantén pulsado</span> uno para ver su fecha
                </p>
                <div className="space-y-3">
                  {item.seasons.map((s, si) => (
                    <div key={si} className="rounded-2xl bg-panel2 p-3.5 ring-1 ring-line">
                      <div className="mb-2.5 flex items-center justify-between">
                        <p className="text-sm font-bold text-snow">Temporada {si + 1}</p>
                        <span className={`text-xs font-semibold ${s.watched === s.eps ? "text-mint" : "text-fog"}`}>
                          {s.watched === s.eps ? "✓ Completa" : `${s.watched}/${s.eps}`}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {Array.from({ length: s.eps }, (_, ei) => {
                          const n = ei + 1;
                          const seen = n <= s.watched;
                          return (
                            <button
                              key={n}
                              onClick={() => { if (lpFired.current) { lpFired.current = false; return; } onSetEpisode(item, si, n); }}
                              onPointerDown={() => pressEp(si, n)}
                              onPointerUp={releaseEp}
                              onPointerLeave={releaseEp}
                              onContextMenu={(e) => e.preventDefault()}
                              aria-label={`Episodio ${n} temporada ${si + 1}`}
                              className={`flex h-8 w-8 select-none items-center justify-center rounded-lg text-[11px] font-bold transition-all duration-150 active:scale-90 ${
                                seen
                                  ? "bg-brass text-ink shadow-sm shadow-brass/30"
                                  : "bg-white/5 text-fog ring-1 ring-line hover:ring-brass/40"
                              }`}
                            >
                              {seen ? <Check size={13} strokeWidth={3.5} /> : n}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {Array.isArray(extras?.reviews) && <Reviews item={item} reviews={extras.reviews} />}

          {!preview && (
            <button
              onClick={() => onRemove(item)}
              className="mx-auto flex items-center gap-1.5 text-xs font-semibold text-fog/70 transition-colors hover:text-red-400"
            >
              <Trash2 size={13} /> Eliminar de mi videoteca
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- añadir (buscador) ---------- */

/* Distintivo de un resultado que ya está en tu videoteca: dice su estado REAL.
   Antes ponía «✓ En tu lista» para todo, y una peli ya vista y puntuada parecía
   seguir pendiente — «mi lista» suena a lista de pendientes, como en Netflix.
   La línea «en tu videoteca» de encima evita confundirlo con el botón «Por ver». */
const BADGE_TONE = {
  watched: "bg-mint/10 text-mint ring-mint/30",
  watchlist: "bg-brass/10 text-brass2 ring-brass/30",
  watching: "bg-white/5 text-snow ring-line",
  paused: "bg-white/5 text-snow ring-line",
  dropped: "bg-white/5 text-fog ring-line",
  skipped: "bg-white/5 text-fog ring-line",
};

function OwnedBadge({ item }) {
  const st = STATUS[item.status] || STATUS.watchlist;
  const Icon = st.icon;
  const extra =
    item.status === "watched" && item.rating ? `★ ${item.rating}`
      : item.type === "series" && (item.status === "watching" || item.status === "paused") ? lastSeenLabel(item)
        : "";
  return (
    <span className="flex shrink-0 flex-col items-end gap-0.5">
      <span className="text-[9px] font-semibold uppercase tracking-wide text-fog/60">en tu videoteca</span>
      <span className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ring-1 ${BADGE_TONE[item.status] || BADGE_TONE.watching}`}>
        <Icon size={11} /> {st.single}
        {extra && <span className="font-semibold opacity-80">· {extra}</span>}
      </span>
    </span>
  );
}

function AddSheet({ lib, tmdbKey, onClose, onAdd, onPreview }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [online, setOnline] = useState(null); // null = sin búsqueda online activa
  useBackLayer(true, onClose);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef(null);
  useEffect(() => inputRef.current?.focus(), []);

  // Con API key de TMDB el buscador es online y global (debounce de 400 ms)
  useEffect(() => {
    if (!tmdbKey || q.trim().length < 2) { setOnline(null); setSearching(false); return; }
    setSearching(true);
    const t = setTimeout(async () => {
      try { setOnline(await searchTmdb(q.trim(), tmdbKey)); }
      catch { setOnline([]); }
      setSearching(false);
    }, 400);
    return () => clearTimeout(t);
  }, [q, tmdbKey]);

  const inLib = (c) => lib.find((i) => sameItem(i, c));
  const pool = online ?? catalogFor(titlesAre()).filter((c) => c.title.toLowerCase().includes(q.trim().toLowerCase()));
  const results = pool.filter((c) => filter === "all" || c.type === filter);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center tab:items-center" role="dialog" aria-modal="true">
      <button className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-fadein" onClick={onClose} aria-label="Cerrar" />
      <div className="animate-sheet relative flex h-[88dvh] w-full max-w-md flex-col rounded-t-[28px] bg-panel ring-1 ring-line tab:max-w-2xl tab:rounded-[28px]">
        <div className="space-y-3 p-5 pb-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-extrabold tracking-tight text-snow">Añadir título</h2>
            <button onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/5 text-snow transition-transform active:scale-90" aria-label="Cerrar buscador">
              <X size={18} />
            </button>
          </div>
          <div className="flex items-center gap-2.5 rounded-2xl bg-panel2 px-4 py-3 ring-1 ring-line focus-within:ring-brass/50">
            <Search size={17} className="shrink-0 text-fog" />
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Busca una peli o serie…"
              className="w-full bg-transparent text-sm text-snow outline-none placeholder:text-fog/60"
            />
          </div>
          <div className="flex gap-2">
            {[["all", "Todo"], ["movie", "Pelis"], ["series", "Series"]].map(([v, l]) => (
              <button
                key={v}
                onClick={() => setFilter(v)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                  filter === v ? "bg-brass text-ink" : "bg-white/5 text-fog ring-1 ring-line"
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-5 pb-8">
          {searching && (
            <p className="flex items-center justify-center gap-2 pt-2 text-xs font-semibold text-fog">
              <Globe size={13} className="animate-spin text-brass" /> Buscando en TMDB…
            </p>
          )}
          {results.map((c) => {
            const owned = inLib(c);
            const added = !!owned;
            return (
              <div key={`${c.type}:${c.tmdbId || c.title}`} className="rounded-2xl bg-panel2 p-2.5 ring-1 ring-line">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => onPreview(c)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left transition-transform active:scale-[.98]"
                    aria-label={`Ver ficha de ${c.title}`}
                  >
                    <Poster item={c} className="h-16 w-12 shrink-0 rounded-xl" emojiClass="text-xl" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-snow">{c.title}</p>
                      <p className="truncate text-xs text-fog">
                        {c.type === "movie" ? "Película" : "Serie"}{c.year ? ` · ${c.year}` : ""}
                        {c.tmdbRating ? <span className="font-semibold text-brass2"> · ★ {c.tmdbRating}</span> : ""}
                      </p>
                      {c.synopsis && (
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-fog/80">{c.synopsis}</p>
                      )}
                    </div>
                  </button>
                  {added ? (
                    <OwnedBadge item={owned} />
                  ) : (
                    <div className="flex shrink-0 flex-col gap-1.5">
                      <button onClick={() => onAdd(c, "watchlist")} className="add-mini justify-center" aria-label={`Añadir ${c.title} a Por ver`}>
                        <Clock3 size={14} /><span>Por ver</span>
                      </button>
                      <button onClick={() => onAdd(c, "watching")} className="add-mini justify-center" aria-label={`Añadir ${c.title} a Viendo`}>
                        <Play size={14} /><span>Viendo</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          {results.length === 0 && !searching && (
            <p className="pt-10 text-center text-sm text-fog">Sin resultados para «{q}» 🎬</p>
          )}
          {!tmdbKey && (
            <p className="flex items-center justify-center gap-1.5 pt-3 text-center text-[11px] text-fog/70">
              <KeyRound size={12} /> Conecta tu API key de TMDB en «Stats» para buscar cualquier título online
            </p>
          )}
        </div>
      </div>
    </div>
  );
}


/* ---------- Descubrir: desliza y decide (el «tinder» de pelis) ---------- */

/* Cierre de la sala: tope de decisiones por tanda para que Descubrir sea un
   ratito de cine y no un pozo de scroll infinito (y el catálogo dure). La tanda
   arranca con la primera decisión y la sala reabre 12 h después. */
const DECK_LIMIT = 30;
const DECK_WINDOW_MS = 12 * 36e5;
const DECK_QUOTA_KEY = "butaca:deckquota:v1";

function loadDeckQuota() {
  try {
    const q = JSON.parse(localStorage.getItem(DECK_QUOTA_KEY));
    if (q && q.start && Date.now() - q.start < DECK_WINDOW_MS) return q;
  } catch { /* datos corruptos o formato viejo: tanda nueva */ }
  return { start: 0, count: 0 };
}
function saveDeckQuota(q) {
  try { localStorage.setItem(DECK_QUOTA_KEY, JSON.stringify(q)); } catch { /* sin hueco */ }
}

/* una del trending, una de otra década, una del trending… variedad temporal */
const interleave = (a, b) => {
  const out = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i]) out.push(a[i]);
    if (b[i]) out.push(b[i]);
  }
  return out;
};

const SWIPE = {
  left: { status: "skipped", label: "NO ME INTERESA", emoji: "👎", color: "#97a3bd" },
  up: { status: "watchlist", label: "POR VER", emoji: "➕", color: "#f4b43e" },
  right: { status: "watched", label: "VISTA", emoji: "✓", color: "#4ade80" },
  // «no sé, hoy no»: no guarda nada — la carta se aparta y ya reaparecerá otro día
  down: { status: null, label: "OTRO DÍA", emoji: "💤", color: "#60a5fa" },
};

/* ---------- Novedades: qué se estrena (idea del usuario: «ya no sé qué series salen») ----------
   Dos pestañas, como en los centros multimedia de toda la vida: Series (lo de tus
   series, estrenos de esta semana y próximamente) y Pelis (cines, plataformas y
   próximos estrenos). Tocar cualquiera abre su ficha. Datos: fetchNews/fetchMyEpisodes. */

const WEEKDAY = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

/** «Hoy», «Mañana», «Ayer», «jue 18» (esta semana) o «18 ene». */
function whenLabel(ymd) {
  if (!ymd) return "";
  const [y, m, d] = ymd.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((date - today) / 864e5);
  if (diff === 0) return "Hoy";
  if (diff === 1) return "Mañana";
  if (diff === -1) return "Ayer";
  if (Math.abs(diff) <= 6) return `${WEEKDAY[date.getDay()]} ${d}`;
  return date.toLocaleDateString("es-ES", { day: "numeric", month: "short" }).replace(".", "");
}

const NEWS_BADGE = {
  series: { text: () => "Serie nueva", cls: "bg-mint/15 text-mint ring-mint/30" },
  season: { text: (e) => `Temporada ${e.season}`, cls: "bg-brass/15 text-brass2 ring-brass/30" },
  episode: { text: (e) => `T${e.season}·E${e.episode}`, cls: "bg-white/5 text-snow ring-line" },
};

/** Campana de una serie: encendida = te avisará; tocar la cambia (`item.alerts`). */
function BellButton({ title, on, onToggle }) {
  const Icon = on ? Bell : BellOff;
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={`Avisos de ${title}`}
      onClick={onToggle}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-transform active:scale-90 ${on ? "text-brass" : "text-fog/50"}`}
    >
      <Icon size={19} className={on ? "fill-brass/25" : ""} />
    </button>
  );
}

/* En series la plataforma va entre la temporada y el día (petición del usuario: «de un
   vistazo, lo que quiero ver y dónde»); en pelis ese sitio ya dice Cines/Streaming. */
function NewsRow({ ev, badge, badgeCls, owned, bell, onOpen }) {
  const when = whenLabel(ev.date);
  const platformFirst = ev.item.type === "series" && ev.provider;
  return (
    <div className="flex items-center rounded-2xl bg-panel ring-1 ring-line">
    <button
      onClick={() => onOpen(ev.item)}
      className="flex min-w-0 flex-1 items-center gap-3 p-2.5 text-left transition-transform active:scale-[.98]"
    >
      <Poster item={ev.item} className="h-16 w-11 shrink-0 rounded-xl" emojiClass="text-xl" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-bold text-snow">{ev.title || ev.item.title}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-fog">
          {badge && <span className={`rounded-full px-2 py-0.5 font-bold ring-1 ${badgeCls}`}>{badge}</span>}
          {/* si no caben junto a la temporada, bajan los dos juntos */}
          <span className="flex min-w-0 max-w-full items-center gap-x-1.5 whitespace-nowrap">
            {platformFirst && <span className="truncate font-semibold text-snow">{ev.provider}{ev.place && <> <span role="img" aria-label={`en ${countryName(ev.place)}`}>{countryFlag(ev.place)}</span></>}</span>}
            {when && <span className={`shrink-0 ${when === "Hoy" ? "font-bold text-mint" : ""}`}>{platformFirst ? `· ${when}` : when}</span>}
            {ev.provider && !platformFirst && <span className="truncate">{when ? "· " : ""}{ev.provider}</span>}
            {/* no se estrena en tu país, sino en el que has sumado: que se vea */}
            {ev.place && !platformFirst && <span className="truncate font-semibold text-snow">· {countryFlag(ev.place)} {countryName(ev.place)}</span>}
          </span>
        </span>
      </span>
      {owned && (
        <span className="max-w-[4.5rem] shrink-0 rounded-xl bg-white/5 px-2 py-0.5 text-center text-[9px] font-bold uppercase leading-tight tracking-wide text-fog ring-1 ring-line">
          {STATUS[owned.status]?.single || "en tu lista"}
        </span>
      )}
    </button>
    {bell && <span className="pr-1.5"><BellButton title={ev.item.title} {...bell} /></span>}
    </div>
  );
}

function NewsSection({ title, hint, children, count }) {
  if (count === 0) return null;
  return (
    <section className="mt-5" aria-label={title}>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 className="shrink-0 text-base font-bold text-snow">{title}</h3>
        {hint && <span className="min-w-0 truncate text-[11px] text-fog/60">{hint}</span>}
      </div>
      <div className="grid grid-cols-1 gap-2 tab:grid-cols-2">{children}</div>
    </section>
  );
}

/** La lista entera de países, invisible encima de lo que se toca: la pinta el sistema. */
function CountrySelect({ value, onChange, label, none, except }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="absolute inset-0 h-full w-full cursor-pointer appearance-none bg-panel text-base text-snow opacity-0"
    >
      {none && <option value="">{none}</option>}
      {COUNTRY_GROUPS.map(([group, list]) => (
        <optgroup key={group} label={group}>
          {Object.entries(list).filter(([code]) => code !== except).map(([code, name]) => <option key={code} value={code}>{countryFlag(code)} {name}</option>)}
        </optgroup>
      ))}
    </select>
  );
}

/** «🇦🇷 Argentina ⌄». Con `also`, el país que se suma al tuyo: «＋ Sumar otro». */
function CountryPicker({ country, onChange, also = false, except, className = "" }) {
  return (
    <span className={`relative inline-flex min-w-0 max-w-full items-center gap-1.5 whitespace-nowrap rounded-full bg-white/5 font-bold ring-1 ring-line focus-within:ring-brass ${country ? "text-snow" : "text-brass"} ${className}`}>
      {country
        ? <><span aria-hidden="true">{countryFlag(country)}</span> <span className="truncate">{countryName(country)}</span> <ChevronDown size={13} className="shrink-0 text-fog" /></>
        : <><Plus size={13} className="shrink-0" /> Sumar otro</>}
      <CountrySelect value={country} onChange={onChange} except={except} label={also ? "Sumar otro país" : "Tu país"} none={also ? "Ninguno, solo el mío" : null} />
    </span>
  );
}

/** Los países más probables a un toque y, al final, «Otro país» con la lista entera. */
function CountryChips({ options, value, onPick, other = "Otro país", except, center = false }) {
  const chip = "inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-bold ring-1 transition-transform active:scale-95";
  return (
    <div className={`flex flex-wrap gap-2 ${center ? "justify-center" : ""}`}>
      {options.map((code) => (
        <button
          key={code}
          aria-pressed={value ? code === value : undefined}
          onClick={() => onPick(code)}
          className={`${chip} ${code === value ? "bg-brass text-ink ring-brass" : "bg-white/5 text-snow ring-line"}`}
        >
          <span aria-hidden="true">{countryFlag(code)}</span> {countryName(code)}
        </button>
      ))}
      <span className={`${chip} relative bg-white/5 text-fog ring-line focus-within:ring-brass`}>
        <Globe size={14} /> {other}
        <CountrySelect value="" onChange={(code) => code && onPick(code)} label={other} none="Elige un país" except={except} />
      </span>
    </div>
  );
}

/** A quien ya usaba la app (hasta la 1.17 era solo de España) y no parece estar en España. */
function CountryAsk({ onPick, onClose }) {
  useBackLayer(true, onClose);
  return (
    <div className="fixed inset-0 z-[62] flex items-end justify-center tab:items-center" role="dialog" aria-modal="true" aria-label="Tu país">
      <button className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-fadein" onClick={onClose} aria-label="Ahora no" />
      <div className="animate-sheet relative w-full max-w-md rounded-t-[28px] bg-panel p-6 pb-[max(env(safe-area-inset-bottom),28px)] ring-1 ring-line tab:rounded-[28px]">
        <p className="text-3xl" aria-hidden="true">🌎</p>
        <h2 className="mt-2 text-xl font-extrabold tracking-tight text-snow">¿En qué país estás?</h2>
        <p className="mb-4 mt-1.5 text-sm leading-relaxed text-fog">
          Butaca ya no es solo de España: verás los estrenos de tu país, dónde ver cada título y cómo se llama allí.
        </p>
        <CountryChips options={countryOptions()} onPick={onPick} />
      </div>
    </div>
  );
}

function NewsView({ lib, tmdbKey, alerts, country, also, onCountry, onAlso, onOpen, onClose }) {
  useBackLayer(true, onClose);
  const [tab, setTab] = useState("series");
  const [news, setNews] = useState(null);     // null = cargando
  const [failed, setFailed] = useState(false);
  const [mine, setMine] = useState(null);
  const [guess, setGuess] = useState(countryIsGuess);
  const [alone, setAloneNow] = useState(wantsAlone); // no quiere sumar otro país

  useEffect(() => {
    let alive = true;
    setNews(null);
    setMine(null);
    setFailed(false);
    fetchNews(tmdbKey).then((d) => alive && setNews(d)).catch(() => alive && setFailed(true));
    fetchMyEpisodes(lib, tmdbKey).then((e) => alive && setMine(e)).catch(() => alive && setMine([]));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tmdbKey, country, also]);
  const pickCountry = (code) => { setGuess(false); onCountry(code); setAloneNow(wantsAlone()); };

  const ownedOf = (item) => lib.find((i) => sameItem(i, item));
  const week = dayFromToday(7);
  // en los estrenos sale TODO, también lo que marcaste como «No me interesa» (con su
  // etiqueta): igual luego apetece. Si la búsqueda general no lo trae, se añade aquí.
  const yours = mine?.filter((e) => !NOT_MINE.includes((lib.find((i) => i.id === e.item.id) || e.item).status));
  const rest = mine?.filter((e) => !yours.includes(e) && !news?.series.some((n) => n.item.tmdbId === e.item.tmdbId && n.season === e.season)) || [];
  const premieres = news ? [...news.series, ...rest].sort((a, b) => a.date.localeCompare(b.date)) : [];
  const seriesWeek = premieres.filter((e) => e.date <= week);
  const seriesSoon = premieres.filter((e) => e.date > week);
  const row = (ev, i, badge, owned = ownedOf(ev.item), bell = null) => (
    <NewsRow
      key={`${ev.item.tmdbId || ev.item.id}-${ev.date}-${i}`}
      ev={ev}
      badge={badge?.text}
      badgeCls={badge?.cls}
      owned={owned}
      bell={bell}
      onOpen={onOpen}
    />
  );
  const seriesRow = (ev, i) => {
    const b = NEWS_BADGE[ev.kind];
    const own = yours?.includes(ev); // en «De tus series» ya se sabe que es tuya
    const text = ev.kind === "season" && own ? `Vuelve · T${ev.season}` : b.text(ev);
    if (!own) return row(ev, i, { text, cls: b.cls });
    // la campana dice la verdad: encendida solo si de este capítulo se avisa
    const now = lib.find((it) => it.id === ev.item.id) || ev.item;
    const on = alertWorthy(ev, now);
    return row(ev, i, { text, cls: b.cls }, null, alerts?.on ? { on, onToggle: () => alerts.set(now, !on) } : null);
  };
  const here = (what) => (also ? `${what} ${countryFlag(country)} + ${countryFlag(also)}` : `${what} en ${countryName(country)}`).trim();
  const loading = (
    <div className="mt-5 space-y-2" aria-label="Cargando">
      {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-[84px] animate-pulse rounded-2xl bg-panel" />)}
    </div>
  );

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-ink" role="dialog" aria-modal="true" aria-label="Novedades">
      <div className="px-5 pb-2 pt-[max(env(safe-area-inset-top),24px)] tab:gutter">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-extrabold tracking-tight text-snow">🗓️ Novedades</h2>
          <button onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/5 text-snow transition-transform active:scale-90" aria-label="Cerrar Novedades">
            <X size={18} />
          </button>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-fog">
          <span>Estrenos en</span>
          <CountryPicker country={country} onChange={pickCountry} className="px-3 py-1.5 text-xs" />
          {(also || country !== "ES") && (
            <span className="inline-flex min-w-0 max-w-full items-center gap-2">
              {also && "y"}
              <CountryPicker also country={also} except={country} onChange={onAlso} className="px-3 py-1.5 text-xs" />
            </span>
          )}
        </div>
        {guess && (
          <div className="mt-3 flex items-center gap-3 rounded-2xl bg-brass/10 p-3 ring-1 ring-brass/25" role="note">
            <p className="min-w-0 flex-1 text-xs leading-relaxed text-fog">
              Hemos puesto <b className="text-snow">{countryName(country)}</b> por la zona horaria de tu móvil. Si no es tu país, cámbialo aquí arriba.
            </p>
            <button onClick={() => pickCountry(country)} className="shrink-0 rounded-full bg-brass px-3 py-1.5 text-xs font-bold text-ink">Está bien</button>
          </div>
        )}
        <div className="mt-3 flex gap-2" role="tablist">
          {[["series", "Series"], ["movies", "Pelis"]].map(([t, label]) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition-colors ${tab === t ? "bg-brass text-ink" : "bg-white/5 text-fog ring-1 ring-line"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-[max(env(safe-area-inset-bottom),20px)] tab:gutter">
        {tab === "series" && alerts && !alerts.on
          && lib.some((i) => i.type === "series" && i.tmdbId && (i.status === "watching" || i.status === "paused")) && (
          <button
            onClick={alerts.toggle}
            className="mt-4 flex w-full items-center gap-3 rounded-2xl bg-brass/10 p-3.5 text-left ring-1 ring-brass/25 transition-transform active:scale-[.98]"
          >
            <Bell size={18} className="shrink-0 text-brass" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-snow">¿Te aviso cuando salgan?</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-fog">
                Una notificación el día que sale un capítulo de las series que estás viendo.
              </span>
            </span>
            <span className="shrink-0 rounded-full bg-brass px-3 py-1.5 text-xs font-bold text-ink">Activar</span>
          </button>
        )}

        {tab === "series" && (
          <NewsSection title="De tus series" hint={alerts?.on ? "toca la campana: 🔔 avisa · 🔕 no" : "última semana y próximas"} count={yours?.length ?? 1}>
            {yours ? yours.map(seriesRow) : <div className="h-[84px] animate-pulse rounded-2xl bg-panel" />}
          </NewsSection>
        )}

        {failed ? (
          <p className="mt-10 text-center text-sm leading-relaxed text-fog">
            Ahora mismo no hay conexión con TMDB. Vuelve a intentarlo en un rato.
          </p>
        ) : !news ? loading : tab === "series" ? (
          <>
            <NewsSection title="Estrenos de estos días" hint="series y temporadas" count={seriesWeek.length}>
              {seriesWeek.map(seriesRow)}
            </NewsSection>
            <NewsSection title="Próximamente" hint="próximas semanas" count={seriesSoon.length}>
              {seriesSoon.map(seriesRow)}
            </NewsSection>
            {!seriesWeek.length && !seriesSoon.length && (
              <p className="mt-8 text-center text-sm text-fog">Estos días no hay estrenos de series a la vista.</p>
            )}
          </>
        ) : (
          <>
            <NewsSection title="En cines" hint={here("estrenos")} count={news.movies.cinema.length}>
              {news.movies.cinema.map((ev, i) => row(ev, i, { text: "Cines", cls: "bg-brass/15 text-brass2 ring-brass/30" }))}
            </NewsSection>
            <NewsSection title="Nuevas en plataformas" hint={here("suscripción")} count={news.movies.streaming.length}>
              {news.movies.streaming.map((ev, i) => row(ev, i, { text: "Streaming", cls: "bg-mint/15 text-mint ring-mint/30" }))}
            </NewsSection>
            <NewsSection title="Próximamente en cines" hint={also ? here("") : null} count={news.movies.soon.length}>
              {news.movies.soon.map((ev, i) => row(ev, i, { text: "Cines", cls: "bg-white/5 text-snow ring-line" }))}
            </NewsSection>
            {news.movies.few && !also && !alone && (
              <div className="mt-5 rounded-2xl bg-brass/10 p-4 ring-1 ring-brass/25" role="group" aria-label="Sumar otro país">
                <p className="text-sm font-bold text-snow">De {countryName(country)} hay pocos estrenos apuntados</p>
                <p className="mb-3 mt-1 text-xs leading-relaxed text-fog">
                  ¿Los juntamos con los de otro país? Los tuyos van siempre primero, y en los demás dice de dónde son.
                </p>
                <CountryChips options={richerCountries(country)} onPick={onAlso} other="Otro" except={country} />
                <button onClick={() => { setAlone(); setAloneNow(true); }} className="mt-3 text-xs font-semibold text-fog underline-offset-2 hover:underline">Así está bien, solo los míos</button>
              </div>
            )}
            {/* países con pocos estrenos apuntados en TMDB: que la pantalla no se quede vacía */}
            <NewsSection title="Estrenos internacionales" hint={`sin fecha en ${countryName(country)}`} count={news.movies.world?.length || 0}>
              {news.movies.world?.map((ev, i) => row(ev, i, { text: "Internacional", cls: "bg-white/5 text-snow ring-line" }))}
            </NewsSection>
            {!news.movies.cinema.length && !news.movies.streaming.length && !news.movies.soon.length && !news.movies.world?.length && (
              <p className="mt-8 text-center text-sm text-fog">Ahora mismo no hay estrenos de pelis que enseñar.</p>
            )}
          </>
        )}
        <p className="mt-6 text-center text-[10px] text-fog/50">Fechas y plataformas: TMDB y JustWatch · pueden variar</p>
      </div>
    </div>
  );
}

function DiscoverDeck({ cards, left, reopenIn, canLoadMore, busy, canUndo, onUndo, onDecide, onInfo, onLoadMore, onClose }) {
  const [drag, setDrag] = useState(null);   // {dx, dy} mientras arrastras
  useBackLayer(true, onClose);
  const [fly, setFly] = useState(null);     // dirección de salida animada
  const startRef = useRef(null);            // {x, y, moved} — moved distingue arrastre de toque
  const dragRef = useRef(null);             // último {dx, dy} real: los pointermove se renderizan
                                            // con retardo y un flick rápido llegaría "corto" al soltar

  const current = cards[0];
  const dirOf = (d) => d
    ? Math.abs(d.dy) > 70 && Math.abs(d.dy) > Math.abs(d.dx) ? (d.dy < 0 ? "up" : "down")
      : d.dx > 70 ? "right" : d.dx < -70 ? "left" : null
    : null;
  const dir = dirOf(drag);

  const release = () => {
    if (fly) return;
    const d = dirOf(dragRef.current);
    dragRef.current = null;
    if (d) {
      setFly(d);
      setTimeout(() => { onDecide(current, d); setFly(null); setDrag(null); }, 260);
    } else {
      setDrag(null);
    }
  };
  const decideByButton = (d) => {
    if (fly || !current) return;
    setFly(d);
    setTimeout(() => { onDecide(current, d); setFly(null); setDrag(null); }, 260);
  };

  const flyTransform = {
    left: "translate(-120vw, 0) rotate(-24deg)",
    right: "translate(120vw, 0) rotate(24deg)",
    up: "translate(0, -120vh)",
    down: "translate(0, 120vh)",
  };

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-ink" role="dialog" aria-modal="true">
      <div className="px-5 pb-2 pt-[max(env(safe-area-inset-top),24px)] tab:mx-auto tab:w-full tab:max-w-xl">
        {/* El contador tiene fila propia junto al título. Antes iba al final de la pista
            y, al aparecer «Deshacer», la columna se estrechaba tanto que «quedan N»
            acababa enterrado en la cuarta línea de letra pequeña. En pantallas
            estrechas el flex-wrap lo baja bajo el título, pero siempre como píldora. */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="text-xl font-extrabold tracking-tight text-snow">Descubrir</h2>
            {left > 0 && left <= 10 && (
              <span className="shrink-0 rounded-full bg-brass/15 px-2.5 py-0.5 text-xs font-bold text-brass2 ring-1 ring-brass/30">
                {left === 1 ? "queda 1" : `quedan ${left}`}
              </span>
            )}
          </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* ¿botón equivocado? devuelve la carta al mazo sin ir a buscarla a la videoteca */}
          {canUndo && (
            <button
              onClick={onUndo}
              className="flex items-center gap-1.5 rounded-full bg-brass/15 px-3 py-2 text-xs font-bold text-brass ring-1 ring-brass/30 transition-transform active:scale-95"
              aria-label="Deshacer la última decisión"
            >
              <RotateCcw size={13} /> Deshacer
            </button>
          )}
          <button onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/5 text-snow transition-transform active:scale-90" aria-label="Cerrar Descubrir">
            <X size={18} />
          </button>
        </div>
        </div>
        <p className="mt-1 text-xs text-fog">desliza: ⬅ no me interesa · ⬆ por ver · ➡ vista · ⬇ otro día</p>
        <p className="text-xs text-fog/70">toca la carta para ver su ficha completa</p>
      </div>

      <div className="relative min-h-0 flex-1 px-6 py-3 tab:mx-auto tab:w-full tab:max-w-xl">
        {left <= 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
            <p className="text-4xl">🌙</p>
            <p className="text-base font-extrabold tracking-tight text-snow">La sala cierra un rato</p>
            <p className="max-w-64 text-sm leading-relaxed text-fog">
              Ya has decidido sobre {DECK_LIMIT} títulos de una tacada. Reabre en ~{reopenIn} h
              — así te da tiempo a ver alguna 😉
            </p>
          </div>
        ) : cards.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
            <p className="text-4xl">{busy ? "🎬" : "🍿"}</p>
            <p className="max-w-60 text-sm text-fog">
              {busy ? "Buscando títulos nuevos…" : "No quedan candidatos por ahora."}
            </p>
            {canLoadMore && (
              <button
                onClick={onLoadMore}
                disabled={busy}
                className="flex items-center gap-2 rounded-full bg-brass px-4 py-2.5 text-sm font-bold text-ink transition-transform active:scale-95 disabled:opacity-60"
              >
                {busy ? <><Globe size={14} className="animate-spin" /> Buscando…</> : "Cargar más"}
              </button>
            )}
          </div>
        ) : (
          cards.slice(0, 3).map((c, i) => {
            const top = i === 0;
            const style = top
              ? fly
                ? { transform: flyTransform[fly], opacity: 0, transition: "transform .26s ease-in, opacity .26s ease-in" }
                : drag
                  ? { transform: `translate(${drag.dx}px, ${drag.dy}px) rotate(${drag.dx * 0.05}deg)` }
                  : { transition: "transform .2s ease-out" }
              : { transform: `scale(${1 - i * 0.05}) translateY(${i * 14}px)`, transition: "transform .25s ease-out" };
            return (
              <div
                key={`${c.type}:${c.tmdbId || c.title}`}
                className="absolute inset-x-6 top-3 bottom-3 touch-none select-none overflow-hidden rounded-[28px] bg-panel ring-1 ring-line"
                style={{ ...style, zIndex: 10 - i }}
                onPointerDown={top ? (e) => { startRef.current = { x: e.clientX, y: e.clientY, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); } : undefined}
                onPointerMove={top ? (e) => {
                  const s = startRef.current;
                  if (!s) return;
                  const dx = e.clientX - s.x, dy = e.clientY - s.y;
                  if (Math.abs(dx) > 8 || Math.abs(dy) > 8) s.moved = true;
                  dragRef.current = { dx, dy };
                  setDrag({ dx, dy });
                } : undefined}
                onPointerUp={top ? () => {
                  const tap = startRef.current && !startRef.current.moved;
                  startRef.current = null;
                  if (tap && !fly) { setDrag(null); onInfo(c); } else release();
                } : undefined}
                onPointerCancel={top ? () => { startRef.current = null; dragRef.current = null; setDrag(null); } : undefined}
              >
                <Poster item={c} className="h-3/5 w-full tab:portrait:h-3/4" emojiClass="text-7xl" />
                {c.tmdbRating && (
                  <span className="absolute right-3 top-3 flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-xs font-bold text-brass2 backdrop-blur">
                    <Star size={11} className="fill-brass2" /> {c.tmdbRating}
                  </span>
                )}
                <div className="flex h-2/5 flex-col gap-1.5 p-4 tab:portrait:h-1/4">
                  <p className="text-xl font-extrabold tracking-tight text-snow">{c.title}</p>
                  <p className="text-xs text-fog">
                    {c.type === "movie" ? "Película" : "Serie"}{c.year ? ` · ${c.year}` : ""}{c.runtime ? ` · ${c.runtime} min` : ""}
                  </p>
                  {c.synopsis
                    ? <p className="line-clamp-4 text-sm leading-relaxed text-fog">{c.synopsisEn && <InEnglish />}{c.synopsis}</p>
                    : <p className="text-sm text-fog/60">Aún no tiene sinopsis. Toca la carta para ver su ficha.</p>}
                </div>
                {top && dir && (
                  <span
                    className="absolute left-1/2 top-16 -translate-x-1/2 rounded-2xl px-4 py-2 text-2xl font-extrabold tracking-widest"
                    style={{ color: SWIPE[dir].color, border: `4px solid ${SWIPE[dir].color}`, background: "rgba(11,14,22,.72)", transform: `translateX(-50%) rotate(${dir === "left" ? -8 : dir === "right" ? 8 : 0}deg)` }}
                  >
                    {SWIPE[dir].emoji} {SWIPE[dir].label}
                  </span>
                )}
              </div>
            );
          })
        )}
      </div>

      {current && left > 0 && (
        <div className="flex items-center justify-center gap-5 px-5 pb-[max(env(safe-area-inset-bottom),20px)] pt-2">
          <button onClick={() => decideByButton("left")} aria-label="No me interesa"
            className="flex h-14 w-14 items-center justify-center rounded-full bg-panel text-2xl ring-1 ring-line transition-transform active:scale-90">
            <ThumbsDown size={22} className="text-fog" />
          </button>
          <button onClick={() => decideByButton("down")} aria-label="Otro día"
            className="flex h-12 w-12 items-center justify-center rounded-full bg-panel text-xl ring-1 ring-line transition-transform active:scale-90">
            💤
          </button>
          <button onClick={() => decideByButton("up")} aria-label="Añadir a Por ver"
            className="flex h-16 w-16 items-center justify-center rounded-full bg-brass text-ink shadow-lg shadow-brass/30 transition-transform active:scale-90">
            <Plus size={30} strokeWidth={2.75} />
          </button>
          <button onClick={() => decideByButton("right")} aria-label="Marcar como vista"
            className="flex h-14 w-14 items-center justify-center rounded-full bg-mint/15 text-mint ring-1 ring-mint/40 transition-transform active:scale-90">
            <Check size={26} strokeWidth={3} />
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------- barra de navegación ---------- */

function TabBar({ tab, onTab, onAdd }) {
  const Item = ({ id, icon: Icon, label }) => (
    <button
      onClick={() => onTab(id)}
      className={`flex flex-1 flex-col items-center gap-1 py-2 text-[10px] font-bold transition-colors ${
        tab === id ? "text-brass" : "text-fog"
      }`}
    >
      <Icon size={21} strokeWidth={tab === id ? 2.5 : 2} />
      {label}
    </button>
  );
  return (
    <nav className="pointer-events-auto sticky bottom-0 z-30 border-t border-line bg-ink/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-md items-center px-2 pb-[max(env(safe-area-inset-bottom),8px)] pt-1 tab:max-w-2xl">
        <Item id="home" icon={Home} label="Hoy" />
        <Item id="movie" icon={Film} label="Pelis" />
        <div className="flex flex-1 justify-center">
          <button
            onClick={onAdd}
            aria-label="Añadir título"
            className="-mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-brass text-ink shadow-xl shadow-brass/30 ring-4 ring-ink transition-transform active:scale-90"
          >
            <Plus size={26} strokeWidth={2.75} />
          </button>
        </div>
        <Item id="series" icon={Tv} label="Series" />
        <Item id="stats" icon={Sparkles} label="Stats" />
      </div>
    </nav>
  );
}

/* ---------- stats (mini) ---------- */

/** «hoy a las 21:04», «ayer a las 21:04», «el 3 de diciembre» (con año si no es este). */
function savedWhen(t) {
  const at = new Date(t);
  const hhmm = at.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  const ayer = new Date(); ayer.setDate(ayer.getDate() - 1);
  if (dayStr(at) === dayStr()) return `hoy a las ${hhmm}`;
  if (dayStr(at) === dayStr(ayer)) return `ayer a las ${hhmm}`;
  const year = at.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" };
  return `el ${at.toLocaleDateString("es-ES", { day: "numeric", month: "long", ...year })}`;
}

/* ---------- copia semanal en Google Drive (la lógica, en drive.js) ---------- */

const DRIVE_ERRORS = {
  consent: "Google pide permiso otra vez: toca «Guardar ahora».",
  cancelled: "No se dio permiso para Drive.",
  network: "Sin conexión con Google Drive. Se reintentará solo.",
  full: "Tu Drive está lleno: libera espacio y vuelve a intentarlo.",
  config: "Google Drive no está disponible en esta versión.",
  gone: "Esa copia ya no está en tu Drive.",
  empty: "Aún no hay nada que guardar: añade tu primer título.",
};
const driveError = (code) => DRIVE_ERRORS[code] || "Google Drive no ha respondido bien. Prueba más tarde.";

function useDrive() {
  const [st, setSt] = useState(driveState);
  useEffect(() => onDriveState(setSt), []);
  return st;
}

function DriveBackup({ drive }) {
  const st = useDrive();
  const [busy, setBusy] = useState(false);
  const run = (job) => async () => {
    if (busy) return;
    setBusy(true);
    try { await job(); } finally { setBusy(false); }
  };
  return (
    <div className="mt-3 rounded-2xl bg-mint/10 p-3 ring-1 ring-mint/25">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-bold text-snow">
            <CloudUpload size={15} className="shrink-0 text-mint" /> Copia semanal en tu Google Drive
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-fog">
            Cada semana, sola: títulos, notas, capítulos y racha. Se recupera en cualquier móvil o tablet.
            Butaca solo ve su propio archivo, nada más de tu Drive.
          </p>
        </div>
        <button
          role="switch"
          aria-checked={!!st.on}
          aria-label="Copia semanal en Google Drive"
          disabled={busy}
          onClick={run(st.on ? drive.off : drive.on)}
          className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${st.on ? "bg-brass" : "bg-panel2 ring-1 ring-line"}`}
        >
          <span className={`absolute top-1 h-5 w-5 rounded-full bg-snow shadow transition-all ${st.on ? "left-6" : "left-1"}`} />
        </button>
      </div>
      {(busy || st.error || st.lastAt) && (
        <div className="mt-2 rounded-lg bg-ink/40 px-2.5 py-1.5 text-[11px] font-semibold leading-relaxed" data-testid="drive-status">
          {busy && <p className="text-fog">Hablando con Google Drive…</p>}
          {!busy && st.error && <p className="text-red-300">⚠️ {driveError(st.error)}</p>}
          {!busy && !!st.lastAt && (
            <p className="flex items-start gap-1.5 text-snow">
              <Check size={13} className={`mt-0.5 shrink-0 ${st.error ? "text-fog" : "text-mint"}`} />
              <span>
                {st.error || !st.on ? "Última copia: " : "Guardada "}{savedWhen(st.lastAt)} · {plural(st.lastCount, "título", "títulos")}
                {st.email && <span className="block break-all font-normal text-fog">en {st.email}</span>}
              </span>
            </p>
          )}
        </div>
      )}
      <div className="mt-2.5 flex gap-2">
        {st.on && (
          <button onClick={run(drive.now)} disabled={busy}
            className="flex-1 rounded-xl bg-panel2 py-2 text-xs font-bold text-snow ring-1 ring-line transition-transform active:scale-95 disabled:opacity-50">
            Guardar ahora
          </button>
        )}
        <button onClick={drive.recover} disabled={busy}
          className="flex-1 rounded-xl bg-panel2 py-2 text-xs font-bold text-snow ring-1 ring-line transition-transform active:scale-95 disabled:opacity-50">
          Recuperar una copia
        </button>
      </div>
    </div>
  );
}

/** Elegir qué copia de Drive recuperar (cada móvil o tablet guarda la suya). */
function DriveRestore({ current, onPick, onClose }) {
  const [copies, setCopies] = useState(null); // null = buscando
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);     // id de la que se está bajando
  const [round, setRound] = useState(0);
  useBackLayer(true, () => (busy ? false : onClose()));
  useEffect(() => {
    let alive = true;
    setError(null); setCopies(null);
    listDriveCopies().then((c) => alive && setCopies(c), (e) => alive && setError(e.code || "error"));
    return () => { alive = false; };
  }, [round]);
  const pick = async (c) => {
    if (busy) return;
    if (current && !window.confirm(`Ahora tienes ${plural(current, "título", "títulos")} en este dispositivo. ¿Cambiarlos por los ${c.count} de esta copia?`)) return;
    setBusy(c.id);
    const code = await onPick(c);
    setBusy(null);
    if (code) setError(code);
  };
  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-ink" role="dialog" aria-modal="true" aria-label="Recuperar una copia">
      <header className="mx-auto w-full max-w-md px-5 pt-[max(env(safe-area-inset-top),24px)]">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-extrabold tracking-tight text-snow">Recuperar una copia</h2>
          <button onClick={onClose} disabled={!!busy} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/5 text-snow active:scale-90" aria-label="Cerrar recuperar">
            <X size={18} />
          </button>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-fog">
          Las que Butaca ha guardado en tu Google Drive. Elige la cuenta que usabas en el otro dispositivo.
        </p>
      </header>
      <div className="mx-auto mt-4 min-h-0 w-full max-w-md flex-1 space-y-2.5 overflow-y-auto px-5 pb-8">
        {error ? (
          <div className="rounded-3xl bg-panel p-5 text-center ring-1 ring-line">
            <p className="text-sm font-semibold text-snow">{driveError(error)}</p>
            <button onClick={() => setRound((n) => n + 1)} className="mt-3 rounded-full bg-brass px-5 py-2 text-sm font-bold text-ink transition-transform active:scale-95">Reintentar</button>
          </div>
        ) : !copies ? (
          <p className="py-10 text-center text-sm text-fog">Buscando en tu Drive…</p>
        ) : copies.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-line p-6 text-center">
            <p className="text-sm font-bold text-snow">No hay copias en esta cuenta</p>
            <p className="mt-1 text-xs leading-relaxed text-fog">
              En el otro dispositivo, abre Butaca → Stats y enciende «Copia semanal en tu Google Drive». Luego vuelve aquí.
            </p>
            <button onClick={() => setRound((n) => n + 1)} className="mt-3 rounded-full bg-panel2 px-5 py-2 text-sm font-bold text-snow ring-1 ring-line transition-transform active:scale-95">Buscar otra vez</button>
          </div>
        ) : (
          <>
            {copies.map((c) => (
              <button
                key={c.id}
                onClick={() => pick(c)}
                disabled={!!busy}
                className="flex w-full items-center justify-between gap-3 rounded-3xl bg-panel p-4 text-left ring-1 ring-line transition-transform active:scale-[.98] disabled:opacity-60"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold text-snow">{c.name}</span>
                  <span className="mt-0.5 block text-xs text-fog">{plural(c.count, "título", "títulos")} · {savedWhen(c.at)}</span>
                </span>
                <span className="shrink-0 text-xs font-bold text-mint">{busy === c.id ? "Bajando…" : "Recuperar"}</span>
              </button>
            ))}
            <p className="px-1 pt-1 text-[11px] leading-relaxed text-fog">
              Después, este dispositivo guardará también su propia copia cada semana. Puedes apagarlo en Stats.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

/* En Hoy: una invitación a activarla (una vez) y, si lleva días fallando, un aviso. */
const DRIVE_ASKED_KEY = "butaca:driveask:v1";
function DriveNudge({ count, wait, onOn, onStats }) {
  const st = useDrive();
  const [asked, setAsked] = useState(() => { try { return !!localStorage.getItem(DRIVE_ASKED_KEY); } catch { return true; } });
  const [busy, setBusy] = useState(false);
  const dismiss = () => { try { localStorage.setItem(DRIVE_ASKED_KEY, "1"); } catch { /* nada */ } setAsked(true); };
  if (driveLate(st)) {
    return (
      <button onClick={onStats} className="flex w-full items-center justify-between gap-3 rounded-3xl bg-red-400/10 p-4 text-left ring-1 ring-red-300/30">
        <span>
          <span className="block text-sm font-bold text-snow">⚠️ Tu copia en Drive no se está guardando</span>
          <span className="mt-0.5 block text-xs text-fog">{st.lastAt ? `La última es de ${savedWhen(st.lastAt).replace(/^el /, "")}` : "Aún no se ha guardado ninguna"} · toca para arreglarlo</span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-red-300" />
      </button>
    );
  }
  if (!busy && (wait || st.on || st.lastAt || asked || count < 10)) return null;
  return (
    <div className="rounded-3xl bg-panel p-4 ring-1 ring-mint/30">
      <p className="flex items-center gap-2 text-sm font-bold text-snow"><CloudUpload size={16} className="text-mint" /> Que no se pierda tu videoteca</p>
      <p className="mt-1 text-xs leading-relaxed text-fog">Guarda una copia cada semana en tu Google Drive. Si cambias o pierdes el móvil, vuelve todo.</p>
      <div className="mt-3 flex gap-2">
        <button
          disabled={busy}
          onClick={async () => { setBusy(true); try { if (await onOn()) dismiss(); } finally { setBusy(false); } }}
          className="rounded-full bg-brass px-4 py-2 text-xs font-bold text-ink transition-transform active:scale-95 disabled:opacity-60"
        >
          {busy ? "Guardando…" : "Activar"}
        </button>
        <button onClick={dismiss} className="rounded-full px-3 py-2 text-xs font-semibold text-fog">Ahora no</button>
      </div>
    </div>
  );
}

/** «Copia preparada hoy a las 21:04 · 312 títulos»: lo último que Butaca dejó preparado
    para la copia de Google (ver backup.js). Subirla ya es cosa de Android. */
function BackupStatus() {
  const [st, setSt] = useState(null);
  useEffect(() => {
    let alive = true;
    mirrorStatus().then((s) => alive && setSt(s));
    const off = onMirrorStatus((s) => alive && setSt(s));
    return () => { alive = false; off(); };
  }, []);
  if (!st) return null;
  const row = "mt-2 flex items-center gap-1.5 rounded-lg bg-ink/40 px-2.5 py-1.5 text-[11px] font-semibold";
  if (st.failed) {
    return <p className={`${row} text-red-300`}>⚠️ No se pudo preparar la copia. Exporta un archivo por si acaso.</p>;
  }
  if (!st.info) {
    return <p className={`${row} text-fog`}>Aún no hay nada que copiar: añade tu primer título.</p>;
  }
  const when = savedWhen(st.info.at);
  const n = st.info.count;
  return (
    <p className={`${row} text-snow`} data-testid="backup-status">
      <Check size={13} className="shrink-0 text-mint" />
      <span>Copia preparada {when} · {n} {n === 1 ? "título" : "títulos"}</span>
    </p>
  );
}

/* Repaso de las vistas dudosas (ver doubtfulSeen). Viene preseleccionado; no cambia
   nada hasta «Guardar», y al marcarlas «de antes» se conserva la fecha original. */
function SeenReview({ lib, onSave, onClose }) {
  useBackLayer(true, onClose);
  const [list] = useState(() => doubtfulSeen(lib));
  const [past, setPast] = useState(() => new Set(list.filter((d) => d.past).map((d) => d.item.id)));
  const toggle = (id) => setPast((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-ink" role="dialog" aria-modal="true" aria-label="Repasar vistas">
      <header className="px-5 pt-[max(env(safe-area-inset-top),24px)] tab:gutter">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-extrabold tracking-tight text-snow">¿Cuándo las viste?</h2>
          <button onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/5 text-snow active:scale-90" aria-label="Cerrar repaso">
            <X size={18} />
          </button>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-fog">
          Las que marcaste seguidas en Descubrir ya están como <span className="font-semibold text-snow">de antes</span>.
          Toca las que sí viste el día que las apuntaste (o al revés).
        </p>
      </header>
      <div className="mt-3 min-h-0 flex-1 overflow-y-auto px-5 pb-4 tab:gutter">
        <div className="grid grid-cols-3 gap-2.5 tab:grid-cols-5 wide:grid-cols-7">
          {list.map(({ item }) => {
            const old = past.has(item.id);
            return (
              <button
                key={item.id}
                onClick={() => toggle(item.id)}
                aria-pressed={!old}
                aria-label={`${item.title} — ${old ? "de antes" : `vista ${seenShort(item)}`}`}
                className={`relative overflow-hidden rounded-xl text-left ring-1 transition-transform active:scale-95 ${old ? "ring-line" : "ring-2 ring-mint"}`}
              >
                <Poster item={item} className={`aspect-[2/3] w-full ${old ? "opacity-45" : ""}`} emojiClass="text-3xl" />
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-1.5 pb-1.5 pt-6">
                  <span className="block truncate text-[10px] font-semibold text-snow">{item.title}</span>
                  <span className={`text-[10px] font-bold ${old ? "text-fog" : "text-mint"}`}>{old ? "De antes" : `✓ ${seenShort(item)}`}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="border-t border-line bg-ink/95 px-5 pb-[max(env(safe-area-inset-bottom),14px)] pt-3 tab:gutter">
        <button
          onClick={() => onSave(list.map((d) => d.item.id), past)}
          className="w-full rounded-full bg-brass py-3.5 text-sm font-bold text-ink shadow-lg shadow-brass/25 transition-transform active:scale-95"
        >
          Guardar · {past.size} de antes, {list.length - past.size} con fecha
        </button>
      </div>
    </div>
  );
}

function StatsView({ lib, activity, tmdbKey, onSaveKey, onReset, onExport, onImport, onReview, recap, alerts, country, also, onCountry, onAlso, drive, onTour }) {
  const [draft, setDraft] = useState(tmdbKey);
  const [editKey, setEditKey] = useState(!tmdbKey); // con clave puesta, el bloque se pliega
  // Con clave integrada en el build no hay nada que configurar: se oculta todo el bloque.
  // Válvula de escape: tocar la línea de atribución lo revela, por si la clave de serie
  // deja de funcionar algún día y alguien necesita poner la suya.
  const [revealKeyBlock, setRevealKeyBlock] = useState(false);
  const ocultarBloqueClave = hasBuiltInKey && !hasOwnTmdbKey() && !revealKeyBlock;
  const fileRef = useRef(null);
  const streak = streakOf(activity);
  const year = new Date().getFullYear();
  const thisYear = lib.filter((i) => seenAt(i) && new Date(seenAt(i)).getFullYear() === year).length;
  const doubtful = useMemo(() => doubtfulSeen(lib), [lib]);
  const rated = lib.filter((i) => i.rating);
  const avg = rated.length ? (rated.reduce((n, i) => n + i.rating, 0) / rated.length).toFixed(1) : null;
  // las que al repasar resultaron ser «de antes» contaron el día que las apuntaste: fuera
  const early = {};
  for (const i of lib) if (i.past && i.watchedAt) { const d = dayStr(new Date(i.watchedAt)); early[d] = (early[d] || 0) + 1; }
  const recordDay = Math.max(0, ...Object.entries(activity).map(([d, n]) => n - (early[d] || 0)));
  const podium = [...lib]
    .filter((i) => i.status === "watched" && i.rating)
    .sort((a, b) => b.rating - a.rating || (b.rewatches || 0) - (a.rewatches || 0) || seenAt(b) - seenAt(a))
    .slice(0, 3);
  const movies = lib.filter((i) => i.type === "movie");
  const series = lib.filter((i) => i.type === "series");
  const eps = series.reduce((n, s) => n + seriesProgress(s).seen, 0);
  const cells = [
    { label: "Horas vistas", value: `${hoursWatched(lib)} h`, icon: Clock3 },
    { label: "Películas vistas", value: movies.filter((m) => m.status === "watched").length, icon: Film },
    { label: "Capítulos vistos", value: eps, icon: Tv },
    { label: "Series terminadas", value: series.filter((s) => s.status === "watched").length, icon: Check },
    { label: "Revisionados", value: lib.reduce((n, i) => n + (i.rewatches || 0), 0), icon: Repeat },
    { label: "Abandonadas", value: lib.filter((i) => i.status === "dropped").length, icon: Ban },
    { label: `Vistas en ${year}`, value: thisYear, icon: CalendarDays },
    { label: "Racha actual", value: streak ? `${streak} ${streak === 1 ? "día" : "días"}` : "—", icon: Flame },
    { label: "Nota media", value: avg ? `★ ${avg}` : "—", icon: Star },
    { label: "Récord en un día", value: recordDay ? `${recordDay} caps` : "—", icon: Sparkles },
  ];
  return (
    <div className="px-5 pb-6 pt-[max(env(safe-area-inset-top),24px)]">
      <h1 className="flex items-center gap-2.5 text-[26px] font-extrabold tracking-tight text-snow">
        <Sparkles className="text-brass" size={24} /> Tu tiempo en pantalla
      </h1>
      <div className="mt-5 grid grid-cols-2 gap-3 tab:grid-cols-5">
        {cells.map((c) => (
          <div key={c.label} className="rounded-3xl bg-panel p-4 ring-1 ring-line">
            <c.icon size={18} className="text-brass" />
            <p className="mt-3 text-2xl font-extrabold tracking-tight text-snow">{c.value}</p>
            <p className="mt-0.5 text-xs font-medium text-fog">{c.label}</p>
          </div>
        ))}
      </div>
      {podium.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-3 text-lg font-bold text-snow">Tu podio</h2>
          <div className="grid grid-cols-3 gap-3 tab:max-w-lg">
            {podium.map((it, i) => (
              <div key={it.id} className="text-center">
                <div className="relative">
                  <Poster item={it} className="aspect-[2/3] w-full rounded-2xl ring-1 ring-line" emojiClass="text-3xl" />
                  <span className="absolute -left-1 -top-2 text-2xl drop-shadow">{["🥇", "🥈", "🥉"][i]}</span>
                </div>
                <p className="mt-1.5 truncate text-xs font-bold text-snow">{it.title}</p>
                <p className="text-[10px] font-semibold text-brass">{"★".repeat(it.rating)}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {ocultarBloqueClave ? null : tmdbKey && !editKey ? (
        <div className="mt-6 flex items-center justify-between gap-3 rounded-3xl bg-panel p-4 ring-1 ring-line">
          <p className="flex min-w-0 items-center gap-2 text-sm font-bold text-snow">
            <Globe size={15} className="shrink-0 text-brass" /> Búsqueda online
            <span className="truncate text-xs font-semibold text-mint">✓ TMDB conectado</span>
          </p>
          <button
            onClick={() => { setDraft(tmdbKey); setEditKey(true); }}
            className="shrink-0 rounded-full bg-panel2 px-3.5 py-2 text-xs font-bold text-fog ring-1 ring-line transition-transform active:scale-95"
          >
            Editar
          </button>
        </div>
      ) : (
        <div className="mt-6 rounded-3xl bg-panel p-4 ring-1 ring-line">
          <p className="flex items-center gap-2 text-sm font-bold text-snow">
            <Globe size={15} className="text-brass" /> Búsqueda online (TMDB)
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-fog">
            Con una API key gratuita de <span className="font-semibold text-snow">themoviedb.org</span> el
            buscador encuentra cualquier título, con carátula y sinopsis en español. La clave se guarda
            solo en tu dispositivo.
          </p>
          <ol className="mt-2 list-decimal space-y-0.5 pl-4 text-xs leading-relaxed text-fog">
            <li>Crea una cuenta gratis en themoviedb.org (2 min)</li>
            <li>En Ajustes → API, solicita una clave («Developer», uso personal)</li>
            <li>Copia la <span className="font-semibold text-snow">API Key</span> y pégala aquí</li>
          </ol>
          <a
            href="https://www.themoviedb.org/settings/api" target="_blank" rel="noreferrer"
            className="mt-2 inline-block text-xs font-semibold text-brass underline-offset-2 hover:underline"
          >
            Abrir themoviedb.org ↗
          </a>
          <div className="mt-3 flex gap-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Pega aquí tu API key…"
              className="min-w-0 flex-1 rounded-xl bg-panel2 px-3 py-2.5 text-xs text-snow ring-1 ring-line outline-none placeholder:text-fog/50 focus:ring-brass/50"
            />
            <button
              onClick={() => { const k = draft.trim(); onSaveKey(k); setEditKey(!k); }}
              className="flex shrink-0 items-center gap-1.5 rounded-xl bg-brass px-3.5 text-xs font-bold text-ink transition-transform active:scale-95"
            >
              <KeyRound size={13} /> Guardar
            </button>
          </div>
          {tmdbKey && (
            <button
              onClick={() => { setDraft(""); onSaveKey(""); }}
              className="mt-2.5 text-xs font-semibold text-fog/70 transition-colors hover:text-red-400"
            >
              Desconectar TMDB
            </button>
          )}
        </div>
      )}

      {/* Atribución obligatoria de TMDB: su logo + el descargo (lo pide su norma de marca).
          El texto sigue haciendo de acceso discreto a la config de clave cuando está oculta. */}
      <div className="mt-3 flex flex-col items-start gap-1.5 px-1">
        <a href="https://www.themoviedb.org/" target="_blank" rel="noreferrer" aria-label="The Movie Database">
          <TmdbLogo className="h-4 w-auto" />
        </a>
        <p
          onClick={() => setRevealKeyBlock(true)}
          className="text-[10px] leading-relaxed text-fog/60"
        >
          This product uses the TMDB API but is not endorsed or certified by TMDB.
        </p>
        <p className="text-[10px] leading-relaxed text-fog/60">
          Plataformas: JustWatch. Algunas carátulas de series: <a href="https://www.tvmaze.com/" target="_blank" rel="noreferrer" className="underline underline-offset-2">TVmaze</a> (CC BY-SA).
        </p>
      </div>

      {/* en tablet, en dos columnas */}
      <div className="tab:mt-3 tab:columns-2 tab:gap-3 tab:[&>*]:mb-3 tab:[&>*]:mt-0 tab:[&>*]:break-inside-avoid">
      {recap && <div className="mt-3"><RecapCard {...recap} /></div>}

      {doubtful.length > 0 && (
        <button
          onClick={onReview}
          className="mt-3 flex w-full items-center gap-3 rounded-3xl bg-brass/10 p-4 text-left ring-1 ring-brass/25 transition-transform active:scale-[.98]"
        >
          <CalendarDays size={18} className="shrink-0 text-brass" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-snow">¿Cuándo las viste?</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-fog">
              {doubtful.length === 1 ? "1 título cuenta como visto" : `${doubtful.length} títulos cuentan como vistos`} el día que
              lo{doubtful.length === 1 ? "" : "s"} apuntaste, aunque quizá fuera hace años. Repásalos y Stats dirá la verdad.
            </span>
          </span>
          <span className="shrink-0 rounded-full bg-brass px-3 py-1.5 text-xs font-bold text-ink">Repasar</span>
        </button>
      )}

      {alerts && (
        <div className="mt-3 flex items-center gap-3 rounded-3xl bg-panel p-4 ring-1 ring-line">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-sm font-bold text-snow">
              <Bell size={15} className="text-brass" /> Avisos de capítulos
            </p>
            <p className="mt-1 text-xs leading-relaxed text-fog">
              Una notificación el día que sale un capítulo de las series que estás viendo, y si
              vuelve alguna que ya acabaste. Con la campana de cada serie eliges de cuáles no.
            </p>
          </div>
          <button
            role="switch"
            aria-checked={alerts.on}
            aria-label="Avisos de capítulos"
            onClick={alerts.toggle}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${alerts.on ? "bg-brass" : "bg-panel2 ring-1 ring-line"}`}
          >
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-snow shadow transition-all ${alerts.on ? "left-6" : "left-1"}`} />
          </button>
        </div>
      )}

      <div className="mt-3 rounded-3xl bg-panel p-4 ring-1 ring-line">
        <p className="flex items-center gap-2 text-sm font-bold text-snow"><Globe size={15} className="text-brass" /> Tu país</p>
        <p className="mb-3 mt-1 text-xs leading-relaxed text-fog">
          De él salen los estrenos, dónde ver cada título y cómo se llama. Si allí hay pocos estrenos, puedes sumar los de otro país.
        </p>
        <div className="flex flex-wrap items-center gap-2 text-xs text-fog">
          <CountryPicker country={country} onChange={onCountry} className="px-3 py-2 text-xs" />
          <span className="inline-flex min-w-0 max-w-full items-center gap-2">
            {also && "y"}
            <CountryPicker also country={also} except={country} onChange={onAlso} className="px-3 py-2 text-xs" />
          </span>
        </div>
      </div>

      <button
        onClick={onTour}
        className="mt-3 flex w-full items-center justify-between rounded-3xl bg-panel p-4 text-left ring-1 ring-line transition-transform active:scale-[.98]"
      >
        <span>
          <span className="flex items-center gap-2 text-sm font-bold text-snow"><Popcorn size={15} className="text-brass" /> Guía rápida</span>
          <span className="mt-1 block text-xs text-fog">Cómo funciona Butaca, en cinco pasos</span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-fog" />
      </button>

      <div className="mt-3 rounded-3xl bg-panel p-4 ring-1 ring-line">
        <p className="flex items-center gap-2 text-sm font-bold text-snow">
          <Download size={15} className="text-brass" /> Copia de seguridad
        </p>
        <p className="mt-1.5 text-xs leading-relaxed text-fog">
          {drive
            ? "Para no perder tu videoteca si cambias o pierdes el móvil."
            : "Exporta tu videoteca a un archivo JSON y guárdalo donde quieras. Importar reemplaza la videoteca actual por la del archivo."}
        </p>
        {drive && <DriveBackup drive={drive} />}
        {backupEnabled() && (
          <div className={`mt-2.5 rounded-2xl p-3 text-[11px] leading-relaxed text-fog ring-1 ${drive ? "ring-line" : "bg-mint/10 ring-mint/25"}`}>
            <p className="flex items-center gap-1.5 text-xs font-bold text-snow">
              <span aria-hidden>🛟</span> Copia automática de Android
            </p>
            <p className="mt-1">
              La hace <span className="font-semibold text-snow">Android</span> con tus otras apps (Ajustes → Google → Copia
              de seguridad). Vuelve al <span className="font-semibold text-snow">estrenar</span> un móvil, si al
              configurarlo eliges la copia del anterior; en uno que ya estaba en uso, no{drive ? "." : ": ahí, Exportar en el viejo e Importar en el nuevo."}
            </p>
            <BackupStatus />
          </div>
        )}
        {drive && (
          <p className="mt-3 text-[11px] leading-relaxed text-fog">
            También puedes guardar un archivo donde quieras. Importar reemplaza la videoteca actual por la del archivo.
          </p>
        )}
        <div className={`flex gap-2 ${drive ? "mt-2" : "mt-3"}`}>
          <button
            onClick={onExport}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-brass py-2.5 text-xs font-bold text-ink transition-transform active:scale-95"
          >
            <Download size={13} /> Exportar
          </button>
          <button
            onClick={() => fileRef.current?.click()}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-panel2 py-2.5 text-xs font-bold text-snow ring-1 ring-line transition-transform active:scale-95"
          >
            <Upload size={13} /> Importar
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            aria-label="Importar copia de seguridad"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImport(f);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      </div>

      <button
        onClick={onReset}
        className="mx-auto mt-6 flex items-center gap-1.5 text-xs font-semibold text-fog/70 transition-colors hover:text-red-400"
      >
        <RotateCcw size={13} /> Borrar toda la videoteca
      </button>

      <p className="mt-4 text-center text-xs text-fog/70">
        {backupEnabled()
          ? "Tu videoteca se guarda en este dispositivo y en la copia de tu cuenta de Google · nunca en servidores de Butaca"
          : "Tu videoteca se guarda en este dispositivo · nunca sale de él"}
      </p>
      {APP_VERSION.name && (
        <p className="mt-2 text-center text-[11px] text-fog/50">
          Butaca {APP_VERSION.name}{isNative() && APP_VERSION.code > 1 ? ` (${APP_VERSION.code})` : ""}
        </p>
      )}
    </div>
  );
}

/* ---------- App ---------- */

let nextId = 1000;

const LIB_KEY = "butaca:lib:v1";

function loadLibrary() {
  try {
    const saved = JSON.parse(localStorage.getItem(LIB_KEY));
    if (Array.isArray(saved) && saved.length) {
      nextId = Math.max(nextId, ...saved.map((i) => i.id)) + 1;
      return saved.map((i) => ({ ...i, poster: i.poster || plainPoster(i.type), genre: i.genre ? genreES(i.genre) : i.genre }));
    }
  } catch { /* datos corruptos: arrancamos de cero */ }
  // videoteca nueva = vacía (los datos de ejemplo confundían: parecían tuyos).
  // ?demo la siembra igual que antes — lo usan los tests y las demos.
  try { if (location.search.includes("demo")) return seedLibrary; } catch { /* SSR/tests */ }
  return [];
}

export default function App() {
  const [lib, setLib] = useState(loadLibrary);
  const [tab, setTab] = useState("home");
  // «atrás» desde Pelis/Series/Stats vuelve a «Hoy»; desde «Hoy», fuera de la app
  useBackLayer(tab !== "home", () => setTab("home"));
  // Pelis abre en «Por ver»: una peli se ve de una sentada y «Viendo» casi siempre está
  // vacía (lo vio el usuario). Se decide al entrar; luego, la última que miraste.
  const [movieTab, setMovieTab] = useState(null);
  const goTab = (t) => {
    if (t === "movie" && !movieTab) {
      const has = (st) => lib.some((i) => i.type === "movie" && i.status === st);
      setMovieTab(!has("watchlist") && has("watched") ? "watched" : "watchlist");
    }
    setTab(t);
  };
  const [seriesTab, setSeriesTab] = useState("watching");
  const [detailId, setDetailId] = useState(null);
  const [preview, setPreview] = useState(null); // ficha de un título aún fuera de la videoteca
  const [addOpen, setAddOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [posters, setPosters] = useState(loadPosterCache);
  const [tmdbKey, setTmdbKey] = useState(loadTmdbKey);
  const [activity, setActivity] = useState(loadActivity);
  const [updates, setUpdates] = useState({}); // series con episodios nuevos en TMDB
  const [extras, setExtras] = useState({}); // por `type:tmdbId`: plataformas, reparto, dirección, tráiler
  const [deck, setDeck] = useState(null); // Descubrir: { cards, page } o null
  // bienvenida: solo para estrenos de verdad (sin marca previa y videoteca vacía)
  const [welcome, setWelcome] = useState(() => {
    try { return !localStorage.getItem(WELCOME_KEY); } catch { return false; }
  });
  const [tour, setTour] = useState(null);              // guía rápida: "first" (tras la bienvenida) | "again"
  const [tourPending, setTourPending] = useState(() => !tourSeen()); // aún sin ver ni saltar
  const [rating, setRating] = useState(null);          // ponerles nota seguidas: { ids, after }
  const [quickStart, setQuickStart] = useState(false); // primeros pasos: «¿Qué has visto ya?»
  const [club, setClub] = useState(null);              // Videoclub: { start: "movie" | "series" | null }
  const [newsOpen, setNewsOpen] = useState(false);     // Novedades: estrenos de series y pelis
  const [country, setCountryNow] = useState(getCountry); // el de los estrenos, las plataformas y los títulos
  const [also, setAlsoNow] = useState(getAlso);         // y el que has sumado, si has sumado alguno
  const [askCountry, setAskCountry] = useState(() => !(welcome && lib.length === 0) && shouldAskCountry());
  const [alertsOn, setAlertsOn] = useState(alertsEnabled); // avisos de capítulos (Android)
  const [reviewOpen, setReviewOpen] = useState(false); // repaso de vistas dudosas
  const [recapOpen, setRecapOpen] = useState(false);   // Tu año en Butaca
  const [driveOpen, setDriveOpen] = useState(false);   // recuperar una copia de Google Drive
  const [deckQuota, setDeckQuota] = useState(loadDeckQuota); // {start, count} de la tanda (cierre 12 h)
  const deckLoading = useRef(false);
  const [deckBusy, setDeckBusy] = useState(false);  // el ref no repinta: esto sí da señal visible
  const [lastDeck, setLastDeck] = useState(null);   // última decisión del deck, para deshacerla
  const toastTimer = useRef(null);

  // diario de actividad: +n capítulos/pelis marcados hoy
  const logActivity = (n = 1) => {
    if (n <= 0) return;
    setActivity((a) => {
      const next = { ...a, [dayStr()]: (a[dayStr()] || 0) + n };
      saveImportant(ACT_KEY, next);
      return next;
    });
  };

  /* día con Butaca aunque no hayas visto nada hoy (vistas «de antes» en Descubrir): la
     racha sigue, pero no suma al récord */
  const touchDay = () => {
    setActivity((a) => {
      if (a[dayStr()] !== undefined) return a;
      const next = { ...a, [dayStr()]: 0 };
      saveImportant(ACT_KEY, next);
      return next;
    });
  };

  /* inverso de logActivity (n = 0: de touchDay): al deshacer, la racha no debe quedarse
     el punto — salvo que hoy hayas apuntado algo más que `exceptId` */
  const unlogActivity = (n = 1, exceptId = null) => {
    const more = libRef.current.some((i) => i.id !== exceptId && i.status === "watched" && dayStr(new Date(i.addedAt || 0)) === dayStr());
    setActivity((a) => {
      const left = Math.max(0, (a[dayStr()] || 0) - n);
      const next = { ...a };
      if (left || more) next[dayStr()] = left; else delete next[dayStr()];
      saveImportant(ACT_KEY, next);
      return next;
    });
  };

  // una vez por apertura: ¿alguna serie en pausa/en curso tiene episodios nuevos?
  useEffect(() => {
    if (!tmdbKey) return;
    checkSeasonUpdates(lib, tmdbKey, (k, seasons) =>
      setUpdates((u) => ({ ...u, [k]: seasons }))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tmdbKey]);

  // los que se guardaron en coreano, japonés, hindi… (antes de la 1.14): su título en inglés
  useEffect(() => {
    if (!tmdbKey) return undefined;
    let alive = true;
    readableTitles(lib, tmdbKey, (item, title) => {
      if (alive) setLib((L) => L.map((i) => (i.id === item.id && i.title === item.title ? { ...i, title, img: i.img || posters[posterKey(i)] } : i)));
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tmdbKey]);

  // La biblioteca vive solo en tu dispositivo
  useEffect(() => {
    saveImportant(LIB_KEY, lib.map(lean));
  }, [lib]);

  // Espejo para la copia de Google de Android (ver backup.js): vuelve al configurar un
  // móvil nuevo desde la copia del anterior, no en un dispositivo que ya estaba en uso.
  useEffect(() => { scheduleMirror({ library: lib.map(lean), activity }); }, [lib, activity]);

  // Carátulas reales para lo que aún no tenga (TVmaze / iTunes / TMDB)
  const missing = lib.filter((i) => !i.img && !(posterKey(i) in posters)).map(posterKey).join("|");
  useEffect(() => {
    if (missing) enrichPosters(lib, tmdbKey, setPosters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing, tmdbKey]);

  const detail = useMemo(() => lib.find((i) => i.id === detailId) || null, [lib, detailId]);

  // al abrir una ficha (real o preview): plataformas, reparto, dirección y tráiler
  const needExtras = (it) => {
    if (!it?.tmdbId || !tmdbKey) return;
    const k = `${it.type}:${it.tmdbId}`;
    if (k in extras) return;
    const scope = countryScope();
    fetchExtras(it, tmdbKey)
      .then((data) => data && scope === countryScope() && setExtras((p) => ({ ...p, [k]: data })))
      .catch(() => { /* sin red: la ficha funciona igual */ });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => needExtras(preview || detail), [detail, preview, tmdbKey]);
  // lo que el Videoclub necesita saber de cada título (y al dar la vuelta a la caja, `peek`)
  const today = dayFromToday(0);
  const clubKit = useMemo(() => ({
    today, notOut: notOutYet, seenAt, length: lengthLabel,
    cover: (i) => i.img || posters[posterKey(i)] || null,
    fresh: (i) => (i.released || "") > dayFromToday(-60) && !notOutYet(i),
    info: (i) => extras[`${i.type}:${i.tmdbId}`],
    peek: needExtras,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [posters, extras, tmdbKey, today]);
  // lo que era «No me interesa» se guardó sin sinopsis: si vuelve a interesarte, la recupera
  useEffect(() => {
    const got = detail && !detail.synopsis && detail.status !== "skipped" && extras[`${detail.type}:${detail.tmdbId}`]?.synopsis;
    const en = extras[`${detail?.type}:${detail?.tmdbId}`]?.synopsisEn;
    if (got) setLib((L) => L.map((i) => (i.id === detail.id ? { ...i, synopsis: got, ...(en ? { synopsisEn: true } : {}) } : i)));
  }, [detail, extras]);

  // ¿queda sitio para guardar?
  const [space, setSpace] = useState(room);
  useEffect(() => { setSpace(room); roomListeners.add(setSpace); return () => { roomListeners.delete(setSpace); }; }, []);

  const say = (msg, ms = 2200) => {
    clearTimeout(toastTimer.current);
    setToast({ msg, ms, key: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), ms);
  };

  /* Avisos de capítulos (src/alerts.js): con ellos activados, al abrir la app, al volver
     a ella (Android puede tenerla días abierta por detrás) y cada vez que cambian tus
     series o su estado, se reprograman los del próximo mes. */
  const libRef = useRef(lib);
  libRef.current = lib;
  const activityRef = useRef(activity);
  activityRef.current = activity;
  const seriesSig = lib
    .filter((i) => i.type === "series" && i.tmdbId)
    .map((i) => `${i.tmdbId}:${i.status}:${i.alerts ?? ""}`).sort().join("|");
  useEffect(() => {
    if (!alertsOn || !tmdbKey) return undefined;
    let t;
    let last = Date.now();
    const sync = () => {
      clearTimeout(t);
      last = Date.now();
      t = setTimeout(async () => {
        // -1: quitaste el permiso en los Ajustes de Android → que el interruptor no mienta
        if ((await syncAlerts(libRef.current, tmdbKey)) === -1) setAlertsOn(false);
      }, 2500);
    };
    const back = () => { if (document.visibilityState === "visible" && Date.now() - last > 36e5) sync(); };
    sync();
    document.addEventListener("visibilitychange", back);
    return () => { clearTimeout(t); document.removeEventListener("visibilitychange", back); };
  }, [alertsOn, tmdbKey, seriesSig]);
  // tocar un aviso abre la ficha de esa serie
  useEffect(() => {
    let off = () => {};
    let alive = true;
    onAlertTap((tmdbId) => {
      const it = libRef.current.find((i) => i.type === "series" && i.tmdbId === tmdbId);
      if (it) { setNewsOpen(false); setPreview(null); setDetailId(it.id); }
    }).then((f) => { if (alive) off = f; else f(); });
    return () => { alive = false; off(); };
  }, []);
  const changeCountry = (code, { quiet = false } = {}) => {
    setCountry(code);
    if (code === country) return;
    setCountryNow(code);
    setAlsoNow(getAlso());
    setExtras({}); // lo que se sabía de «dónde verla» era de otro país
    if (!quiet) say(`${countryFlag(code)} Ahora, estrenos y plataformas de ${countryName(code)}`);
  };
  const changeAlso = (code) => {
    setAlso(code);
    setAlsoNow(getAlso());
    setExtras({});
    say(code ? `${countryFlag(country)} + ${countryFlag(code)} Sumados los estrenos de ${countryName(code)}` : `${countryFlag(country)} Solo los estrenos de ${countryName(country)}`);
  };
  /* Los títulos de tu videoteca, como se llaman en tu país (los de la 1.17 eran los de España).
     Sin prisa y por detrás; si se corta, sigue la próxima vez. */
  const titling = useRef(0);
  const oldTitles = lib.some(needsLocalTitle);
  useEffect(() => {
    if (!tmdbKey || !oldTitles || askCountry) return;
    const run = ++titling.current;
    const spanish = titlesAre();
    localTitles(libRef.current, tmdbKey, (changes) => {
      setLib((L) => L.map((i) => (changes.has(i.id) ? { ...i, img: i.img || posters[posterKey(i)], ...changes.get(i.id) } : i)));
    }, () => run === titling.current && titlesAre() === spanish).then((n) => {
      if (n) say(`🎬 ${plural(n, "título", "títulos")} de tu videoteca, ya con el nombre de ${spanish === "MX" ? "Latinoamérica" : "España"}`, 4000);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tmdbKey, country, oldTitles, askCountry]);
  const toggleAlerts = async () => {
    if (alertsOn) {
      await disableAlerts();
      setAlertsOn(false);
      say("🔕 Avisos de capítulos desactivados");
      return;
    }
    const ok = await enableAlerts();
    setAlertsOn(ok);
    say(
      ok ? "🔔 Te avisaré el día que salga un capítulo de tus series"
        : "Sin permiso para avisarte: actívalo en Ajustes → Apps → Butaca → Notificaciones",
      ok ? 3000 : 5000
    );
  };
  // la campana de cada serie
  const setSeriesAlerts = (item, on) => {
    patch(item.id, (i) => ({ ...i, alerts: on }));
    if (!on) cancelSeriesAlerts(item.tmdbId);
    say(on ? `🔔 Te avisaré de cada capítulo de «${item.title}»` : `🔕 Sin avisos de «${item.title}»`);
  };
  const alerts = alertsSupported() ? { on: alertsOn, toggle: toggleAlerts, set: setSeriesAlerts } : null;

  // Si main.jsx ha recuperado la videoteca de la copia de Android, que se note.
  useEffect(() => {
    const n = takeRestoredCount();
    if (n) say(`🛟 Recuperada tu videoteca de la copia de Google: ${n} ${n === 1 ? "título" : "títulos"}`, 6000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* toast con estrellas: al terminar algo, puntúalo ahí mismo sin abrir la ficha */
  const sayRate = (msg, id, past = false) => {
    clearTimeout(toastTimer.current);
    const ms = 7000; // tiempo de sobra para puntuar
    setToast({ msg, ms, key: Date.now(), rateId: id, past });
    toastTimer.current = setTimeout(() => setToast(null), ms);
  };

  const patch = (id, fn) => setLib((L) => L.map((i) => (i.id === id ? fn(i) : i)));

  /* al completar (o completar de nuevo): cuadrar estado, revisionados y fecha de visionado */
  const finish = (i) => ({
    ...i,
    status: "watched",
    watchedAt: Date.now(), dated: true, past: undefined,
    rewatches: i.rewatching ? (i.rewatches || 0) + 1 : i.rewatches,
    rewatching: undefined,
  });

  /* cambia cuándo la viste: "now", "past" (hace tiempo) o una fecha (ms) */
  const setSeen = (id, when) => {
    const item = libRef.current.find((i) => i.id === id);
    if (!item) return;
    const isToday = (ts) => !!ts && dayStr(new Date(ts)) === dayStr();
    const at = when === "now" ? Date.now() : when === "past" ? 0 : when;
    if (isToday(seenAt(item)) && !isToday(at)) unlogActivity(1);
    if (!isToday(seenAt(item)) && isToday(at)) logActivity(1);
    patch(id, (i) => (at
      ? { ...i, watchedAt: at, dated: true, past: undefined }
      : { ...i, watchedAt: undefined, dated: undefined, past: true }));
  };

  /* repaso de vistas dudosas: las «de antes» conservan su fecha por si acaso */
  const saveReview = (ids, past) => {
    const all = new Set(ids);
    setLib((L) => L.map((i) => (!all.has(i.id) ? i : past.has(i.id) ? { ...i, past: true } : { ...i, dated: true })));
    setReviewOpen(false);
    say(`🗂️ Listo: ${past.size} de antes y ${ids.length - past.size} con su fecha`, 3500);
  };

  /* +1 capítulo (o terminar película) — la acción de un solo toque */
  const advance = (item) => {
    logActivity(1);
    if (item.type === "movie") {
      patch(item.id, finish);
      const msg = item.rewatching ? `🔁 «${item.title}» vista otra vez` : `🎬 «${item.title}» marcada como vista`;
      if (item.rating) say(msg); else sayRate(msg, item.id);
      return;
    }
    const prog = seriesProgress(item);
    if (!prog.next) return;
    const { season, ep } = prog.next;
    const willFinish = prog.seen + 1 === prog.total;
    patch(item.id, (i) => {
      const next = {
        ...i,
        status: ["watchlist", "paused", "dropped"].includes(i.status) ? "watching" : i.status,
        seasons: i.seasons.map((s, si) => (si === season - 1 ? { ...s, watched: ep } : s)),
      };
      return willFinish ? finish(next) : next;
    });
    const msg = willFinish
      ? item.rewatching ? `🔁 ¡Revisionado de «${item.title}» completado!` : `🏆 ¡«${item.title}» terminada!`
      : `✓ ${epLabel(prog.next)} de «${item.title}»`;
    if (willFinish && !item.rating) sayRate(msg, item.id); else say(msg);
  };

  /* fija el último episodio visto con un toque (toggle si repites en el mismo) */
  const setEpisode = (item, seasonIdx, ep) => {
    const next = withLastEpisode(item, seasonIdx, ep);
    logActivity(next.seasons.reduce((n, s) => n + s.watched, 0) - seriesProgress(item).seen);
    const done = next.seasons.every((s) => s.watched === s.eps);
    patch(item.id, (i) =>
      done ? finish({ ...i, seasons: next.seasons })
        : { ...i, seasons: next.seasons, status: i.status === "watched" ? "watching" : i.status }
    );
    if (done && item.status !== "watched" && !item.rating) sayRate(`🏆 ¡«${item.title}» terminada!`, item.id);
  };

  /* revisionado: pelis suman al contador; series reinician el progreso sin perder el historial */
  const rewatch = (item) => {
    if (item.type === "movie") {
      logActivity(1);
      patch(item.id, (i) => ({ ...i, rewatches: (i.rewatches || 0) + 1, watchedAt: Date.now(), dated: true, past: undefined }));
      say(`🔁 «${item.title}» vista otra vez`);
      return;
    }
    patch(item.id, (i) => ({
      ...i,
      status: "watching",
      rewatching: true,
      seasons: i.seasons.map((s) => ({ ...s, watched: 0 })),
    }));
    setDetailId(null);
    say(`🔁 Revisionado nº${(item.rewatches || 0) + 1} de «${item.title}» en marcha`);
  };

  const setStatus = (item, status) => {
    if (status === "watched") {
      if (item.status === "watched") return; // ya lo estaba: que no le cambie la fecha
      logActivity(1);
    }
    patch(item.id, (i) => {
      // marcar como vista completa todos los capítulos (y cierra el revisionado si lo había)
      if (status === "watched") {
        return finish({
          ...i,
          seasons: i.seasons ? i.seasons.map((s) => ({ ...s, watched: s.eps })) : i.seasons,
        });
      }
      return { ...i, status };
    });
    if (status === "watched" && !item.rating) sayRate(`✓ «${item.title}» vista`, item.id);
    else say(`Movida a «${STATUS[status].single}»`);
  };

  /* primeros pasos: añade de golpe lo marcado en «¿Qué has visto ya?». Se hidrata
     (temporadas, duración, géneros) de 4 en 4 para no tardar ni saturar TMDB.
     Sin fecha de visionado ni actividad: son vistas de antes, no de hoy — no deben
     inflar la racha, el récord del día ni «vistas este año». */
  /* ponerles nota seguidas: la lista se fija al abrir (si no, desaparecerían al puntuarlas) */
  const rateMany = (items, after = null) => setRating({ ids: items.map((i) => i.id), after });
  const closeRating = () => {
    const n = rating.ids.filter((id) => libRef.current.find((i) => i.id === id)?.rating).length;
    setRating(null);
    if (rating.after) rating.after();
    else if (n) say(`⭐ ${plural(n, "título", "títulos")} con nota`);
  };

  const addStarter = async (picks, onProgress) => {
    const queue = picks.map((p, i) => ({ ...p, i }));
    const out = [];
    let done = 0;
    const worker = async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        let item = job.item;
        try { item = await hydrateTmdbItem(item, tmdbKey); } catch { /* con lo que hay */ }
        if (item.type === "series" && !item.seasons) item = { ...item, seasons: [{ eps: 8, watched: 0 }] };
        if (job.status === "watched" && item.seasons) {
          item = { ...item, seasons: item.seasons.map((s) => ({ ...s, watched: s.eps })) };
        }
        // el orden en que las tocaste: la primera queda arriba en «Reciente»
        out[job.i] = { ...item, id: ++nextId, status: job.status, addedAt: Date.now() - job.i, poster: { ...item.poster } };
        onProgress(++done);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    const added = out.filter(Boolean);
    setLib((L) => [...added.filter((e) => !L.some((i) => sameItem(i, e))), ...L]);
    setQuickStart(false);
    const following = added.filter((i) => i.status === "watching").length;
    const ready = () => say(
      following
        ? `🍿 ¡Listo! ${added.length} en tu videoteca · toca tus series para marcar por dónde vas`
        : `🍿 ¡Listo! ${added.length} títulos en tu videoteca`,
      following ? 4500 : 3000
    );
    const seen = added.filter((i) => i.status === "watched");
    if (seen.length) rateMany(seen, ready); else ready();
  };

  /* `past`: ya la habías visto (Descubrir) — sin fecha y sin contar como vista hoy */
  const addFromCatalog = async (c, status, { past = false } = {}) => {
    let item = c;
    if (c.tmdbId) {
      // resultado online: traer temporadas/duración reales antes de guardar
      try { item = await hydrateTmdbItem(c, tmdbKey); }
      catch { /* si falla, se añade igualmente con lo que hay */ }
    }
    // una serie sin temporadas (trending, o hidratación fallida) rompería el progreso
    if (item.type === "series" && !item.seasons) item = { ...item, seasons: [{ eps: 8, watched: 0 }] };
    let entry = { ...item, id: ++nextId, status, addedAt: Date.now(), poster: { ...item.poster } };
    if (status === "watched") {
      entry = {
        ...entry,
        ...(past ? { past: true } : { watchedAt: Date.now(), dated: true }),
        seasons: entry.seasons ? entry.seasons.map((s) => ({ ...s, watched: s.eps })) : entry.seasons,
      };
      if (past) touchDay(); else logActivity(1);
    }
    setLib((L) => [entry, ...L]);
    if (status === "skipped") say(`👎 «${entry.title}»: no me interesa`);
    else if (status === "watched") sayRate(past ? `✓ «${entry.title}» · ya la habías visto` : `＋ «${entry.title}» en «Vista»`, entry.id, past);
    else say(`＋ «${entry.title}» en «${STATUS[status].single}»`);
    return entry; // lo devuelve para que «deshacer» sepa esperar a que esté guardado
  };

  /* abrir un resultado de búsqueda: ficha real si ya está, preview si no */
  const openFromSearch = async (c) => {
    const existing = lib.find((i) => sameItem(i, c));
    if (existing) { setDetailId(existing.id); return; }
    let item = c;
    if (c.tmdbId) {
      try { item = await hydrateTmdbItem(c, tmdbKey); } catch { /* preview con lo que hay */ }
    }
    if (item.type === "series" && !item.seasons) item = { ...item, seasons: [{ eps: 8, watched: 0 }] };
    setPreview({ ...item, status: undefined });
  };

  /* primera acción dentro de la preview ⇒ se guarda en la videoteca con esa acción hecha */
  const adopt = (c, status, mutate) => {
    const fromDeck = !!deck && deck.cards.some((d) => sameItem(d, c)); // Descubrir: es de antes
    let item = { ...c, id: ++nextId, status, addedAt: Date.now(), poster: { ...c.poster } };
    if (mutate) item = mutate(item);
    if (item.status === "watched") {
      // adoptada como ya vista: temporadas completas y fecha de visionado
      item = {
        ...item,
        ...(fromDeck ? { past: true } : { watchedAt: Date.now(), dated: true }),
        seasons: item.seasons ? item.seasons.map((s) => ({ ...s, watched: s.eps })) : item.seasons,
      };
    }
    // para hoy cuenta UNA cosa, la que acabas de ver: si dices que vas por el T3·E5, los
    // capítulos anteriores no son de hoy
    if (item.status === "watched" || lastSeenLabel(item)) {
      if (fromDeck) touchDay(); else logActivity(1);
    }
    setLib((L) => [item, ...L]);
    // si venía del deck de Descubrir, su carta ya está decidida: fuera (y gasta turno)
    if (fromDeck) spendDeckTurn();
    decided.current.add(itemKey(item));
    setDeck((d) => d && { ...d, cards: d.cards.filter((c) => !sameItem(c, item)) });
    setPreview(null);
    setDetailId(item.id);
    const where = lastSeenLabel(item);
    say(
      item.status === "watching" && where
        ? `＋ «${item.title}» — te quedaste en ${where}`
        : `＋ «${item.title}» en «${STATUS[item.status].single}»`
    );
  };

  const adoptEpisode = (c, seasonIdx, ep) => {
    adopt(c, "watching", (item) => {
      const next = withLastEpisode(item, seasonIdx, ep);
      return next.seasons.every((s) => s.watched === s.eps) ? { ...next, status: "watched" } : next;
    });
  };

  /* toque largo sobre un episodio: ¿cuándo se emitió (o cuándo sale)?
     Devuelve el mensaje — la ficha lo muestra arriba, sobre el póster. */
  const showEpisodeDate = async (item, seasonIdx, ep) => {
    const label = `T${seasonIdx + 1}·E${ep}`;
    if (!item.tmdbId || !tmdbKey) return `${label} — sin fecha (necesita TMDB)`;
    try {
      const eps = await fetchSeasonDates(item, seasonIdx + 1, tmdbKey);
      const air = eps.find((e) => e.ep === ep)?.air;
      const fmt = longDate(air);
      if (!fmt) return `${label} — aún sin fecha de emisión`;
      return Date.parse(air) > Date.now()
        ? `🗓️ ${label} sale el ${fmt}`
        : `🗓️ ${label} se emitió el ${fmt}`;
    } catch { return "Sin conexión para consultar la fecha"; }
  };

  /* ruleta «¿qué veo hoy?»: un candidato al azar de tu «Por ver» */
  const surprise = () => {
    const all = lib.filter((i) => i.status === "watchlist");
    const out = all.filter((i) => !notOutYet(i)); // nada de proponer algo que sale en 2027
    const pool = out.length ? out : all;
    if (pool.length === 0) { say("Tu «Por ver» está vacía 🎬"); return; }
    const pick = pool[Math.floor(Math.random() * pool.length)];
    setDetailId(pick.id);
    say(`🎲 ¿Qué tal «${pick.title}»?`);
  };

  /* tarjeta para compartir (Web Share en móvil, descarga PNG en escritorio) */
  const doShare = async (item) => {
    try {
      // sin terminar, la tarjeta presume de progreso o de buena pinta en vez de estrellas
      const tagline = item.status === "watched" ? null
        : item.status === "watchlist" ? "✨ ¡Qué buena pinta!"
          : item.type === "movie" ? "▶ Viéndola"
            : lastSeenLabel(item) ? `▶ Voy por ${lastSeenLabel(item)}` : "▶ Empezándola";
      const shareTitle = item.status === "watched" ? `He visto ${item.title}`
        : item.status === "watchlist" ? `Quiero ver ${item.title}` : `Estoy viendo ${item.title}`;
      const result = await shareCard(item, [item.img, posters[posterKey(item)]], tagline, shareTitle);
      if (result === "cancelled") return; // cerró el menú de compartir: sin aviso
      say(result === "shared" ? "📤 Tarjeta compartida" : "🖼️ Tarjeta descargada");
    } catch {
      say("No se pudo crear la tarjeta");
    }
  };

  /* Tu año en Butaca: con menos de 3 títulos vistos ese año no hay resumen que contar */
  const recap = useMemo(() => buildRecap(lib, activity, recapYear()), [lib, activity]);
  const recapCard = recap.total >= 3 ? { year: recap.year, onOpen: () => setRecapOpen(true) } : null;
  const doShareRecap = async (movie, series) => {
    try {
      const result = await shareRecap(recap, movie, series, (i) => [i.img, posters[posterKey(i)]]);
      if (result !== "cancelled") say(result === "shared" ? "📤 ¡Compartido!" : "🖼️ Imagen descargada");
    } catch {
      say("No se pudo crear la imagen");
    }
  };

  /* hay episodios nuevos en TMDB: fusionar temporadas conservando tu progreso */
  const applyUpdate = (item) => {
    const remote = updates[posterKey(item)];
    if (!remote) return;
    patch(item.id, (i) => ({
      ...i,
      seasons: remote.map((eps, si) => ({ eps, watched: Math.min(i.seasons[si]?.watched ?? 0, eps) })),
      status: i.status === "watched" ? "paused" : i.status,
    }));
    setUpdates((u) => {
      const n = { ...u };
      delete n[posterKey(item)];
      return n;
    });
    say(`🎉 «${item.title}» actualizada con los episodios nuevos`);
  };

  /* Descubrir: candidatos que no están ya en tu videoteca. `decided` cubre las
     decisiones aún guardándose (la hidratación TMDB es asíncrona): sin ello, la
     recarga de trending podría volver a colar una carta recién descartada. */
  const decided = useRef(new Set());
  const notOwned = (cards) =>
    cards.filter((c) => !lib.some((i) => sameItem(i, c)) && !decided.current.has(itemKey(c)));

  /* una del trending, una de otra década — ya filtrado a lo que no tienes y
     EQUILIBRADO: los clásicos nunca superan a los estrenos frescos de la tanda
     (con el trending agotado quedan de goteo, no de alud). Dedupe del lote:
     un clásico puede venir también re-trending. */
  const fetchDeckPage = async (page) => {
    const [trending, classics] = await Promise.all([
      fetchTrending(tmdbKey, page),
      fetchClassics(tmdbKey, Math.ceil(page / 2)).catch(() => []),
    ]);
    const freshT = notOwned(trending);
    const freshC = notOwned(classics).slice(0, Math.max(freshT.length, 3));
    const seen = new Set();
    return interleave(freshT, freshC).filter((c) => {
      const k = itemKey(c);
      return seen.has(k) ? false : (seen.add(k), true);
    });
  };

  /* Recolector de páginas de TMDB. Tras meses de uso hay cientos de títulos ya
     decididos, así que una página entera puede venir filtrada y no aportar NADA.
     Por eso insistimos varias páginas en una sola llamada, en vez de rendirnos:
     antes cada pulsación de «Cargar más» avanzaba una sola página y el usuario
     tenía que darle muchas veces hasta acertar con una que trajera algo. */
  const collectDeckPages = async ({ from, seedKeys, target, budget, onBatch }) => {
    const seen = new Set(seedKeys);
    let page = from, added = 0, tries = 0;
    while (added < target && tries < budget) {
      tries += 1;
      page += 1;
      // (solo las que se van a enseñar: arreglar textos cuesta una consulta por carta)
      const batch = await readableCards((await fetchDeckPage(page)).filter((c) => !seen.has(itemKey(c))), tmdbKey);
      batch.forEach((c) => seen.add(itemKey(c)));
      added += batch.length;
      onBatch(batch, page);
    }
    return added;
  };

  const openDiscover = async () => {
    setDeckQuota(loadDeckQuota()); // por si la tanda de 12 h expiró desde el arranque
    decided.current = new Set(); // lo decidido ya está en la videoteca a estas alturas
    setLastDeck(null);           // el deshacer no cruza de una tanda a otra
    setDeck({ cards: notOwned(catalogFor(titlesAre())), page: 0 });
    if (tmdbKey && !deckLoading.current) {
      deckLoading.current = true;
      setDeckBusy(true);
      try {
        let relevado = false; // la primera tanda de TMDB releva al catálogo local
        await collectDeckPages({
          from: 0, seedKeys: [], target: 12, budget: 8,
          onBatch: (batch, page) => {
            const releva = !relevado && batch.length > 0;
            if (releva) relevado = true;
            // fusión funcional: seguimos paginando de fondo y el usuario ya puede
            // decidir — sin esto, una tanda tardía resucitaría cartas ya decididas
            setDeck((d) => {
              if (!d) return d;
              const base = releva ? [] : d.cards;
              const seen = new Set(base.map(itemKey));
              const fresh = batch.filter((c) => !seen.has(itemKey(c)) && !decided.current.has(itemKey(c)));
              return { cards: [...base, ...fresh], page };
            });
          },
        });
      } catch { /* sin red a mitad: jugamos con lo que haya (o el catálogo local) */ }
      deckLoading.current = false;
      setDeckBusy(false);
    }
  };

  /* `auto`: rellenado en segundo plano al quedar pocas cartas. Ahí no avisamos de
     nada — el toast pisaría el de la decisión que acabas de tomar — y gastamos
     menos páginas; la insistencia larga se reserva al «Cargar más» que tú pulsas. */
  const deckMore = async ({ auto = false } = {}) => {
    if (!tmdbKey || !deck || deckLoading.current) return;
    deckLoading.current = true;
    setDeckBusy(true);
    try {
      const added = await collectDeckPages({
        from: deck.page,
        seedKeys: deck.cards.map(itemKey),
        target: 6,
        budget: auto ? 4 : 8,
        // el orden del trending baila entre páginas: mezclamos sin repetir, y sin
        // recuperar lo decidido mientras cargaba
        onBatch: (batch, page) => setDeck((d) => {
          if (!d) return d;
          const seen = new Set(d.cards.map(itemKey));
          const fresh = batch.filter((c) => !seen.has(itemKey(c)) && !decided.current.has(itemKey(c)));
          return { cards: [...d.cards, ...fresh], page };
        }),
      });
      if (!added && !auto) say("Sin novedades ahora mismo — inténtalo más tarde 🍿");
    } catch { say("Sin conexión con TMDB"); }
    deckLoading.current = false;
    setDeckBusy(false);
  };

  /* gasta un turno de la tanda (la primera decisión la arranca) */
  const spendDeckTurn = () => {
    setDeckQuota((q) => {
      const next = q.start && Date.now() - q.start < DECK_WINDOW_MS
        ? { ...q, count: q.count + 1 }
        : { start: Date.now(), count: 1 };
      saveDeckQuota(next);
      return next;
    });
  };

  /* devuelve el turno: una decisión deshecha no debe gastar cupo */
  const refundDeckTurn = () => {
    setDeckQuota((q) => {
      const next = { ...q, count: Math.max(0, q.count - 1) };
      saveDeckQuota(next);
      return next;
    });
  };

  /* Deshacer la última decisión del deck («me he equivocado de botón»).
     Devuelve la carta al mazo, el turno al cupo y borra lo que se guardó.
     Espera a `pending` porque addFromCatalog hidrata en segundo plano: sin eso,
     deshacer muy rápido dejaría el título huérfano en la videoteca. */
  const undoDeckDecision = async () => {
    const a = lastDeck;
    if (!a) return;
    setLastDeck(null);
    decided.current.delete(itemKey(a.card));
    setDeck((d) => d && { ...d, cards: [a.card, ...d.cards] });
    refundDeckTurn();
    setToast(null); // el toast de estrellas apuntaba a lo que estamos quitando
    if (a.dir !== "down") {
      try { await a.pending; } catch { /* si falló al guardar, nada que quitar */ }
      const saved = libRef.current.find((i) => sameItem(i, a.card));
      setLib((L) => L.filter((i) => !sameItem(i, a.card)));
      if (saved?.status === "watched") unlogActivity(seenAt(saved) ? 1 : 0, saved.id);
    }
    say(`↩️ «${a.card.title}» vuelve al mazo`);
  };
  const deckLeft = DECK_LIMIT - (deckQuota.start && Date.now() - deckQuota.start < DECK_WINDOW_MS ? deckQuota.count : 0);

  const deckDecide = (card, dir) => {
    if (deckLeft <= 0) return; // la sala está cerrada
    spendDeckTurn();
    decided.current.add(itemKey(card)); // en ⬇ solo aparta la carta esta tanda
    let pending = null;
    if (dir === "down") {
      say(`💤 «${card.title}» — otro día será`);
    } else {
      // siempre por addFromCatalog: hidrata TMDB (temporadas/duración) y normaliza
      // el título antes de guardarlo — una serie sin `seasons` rompería el render
      pending = addFromCatalog(card, SWIPE[dir].status, { past: true });
    }
    setLastDeck({ card, dir, pending }); // por si te has equivocado de botón
    setDeck((d) => d && { ...d, cards: d.cards.filter((c) => c !== card) });
    if (deck && deck.cards.length <= 3 && tmdbKey) deckMore({ auto: true });
  };

  const saveKey = (key) => {
    saveTmdbKey(key);
    setTmdbKey(key);
    say(key ? "🔑 TMDB conectado" : "TMDB desconectado");
  };

  const resetData = () => {
    if (!window.confirm("¿Borrar toda tu videoteca de este dispositivo? No hay vuelta atrás (exporta antes una copia si dudas).")) return;
    try { localStorage.removeItem(LIB_KEY); } catch { /* nada */ }
    setLib([]);
    say("Videoteca vacía — empezamos de cero 🍿");
  };

  /* Todo lo que no se puede volver a bajar: la videoteca (con notas, fechas y campanas),
     los días de la racha y lo elegido en «Tu año». Lo mismo en el archivo y en Drive. */
  const snapshot = () => {
    let recaps = {};
    try { recaps = JSON.parse(localStorage.getItem(RECAP_KEY)) || {}; } catch { /* nada */ }
    return { library: libRef.current.map(lean), activity: activityRef.current, recap: recaps };
  };

  const exportData = async () => {
    const payload = { app: "butaca", version: 1, exportedAt: new Date().toISOString(), ...snapshot() };
    const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
    const name = `butaca-${new Date().toISOString().slice(0, 10)}.json`;
    try {
      // En la app de Android la descarga del navegador no funciona: saveBlob abre el
      // menú del sistema para que elijas dónde guardarla (Drive, Archivos, correo…).
      const how = await saveBlob(blob, name);
      if (how === "cancelled") return;
      say(how === "downloaded" ? "💾 Copia exportada" : "💾 Copia lista para guardar");
    } catch {
      say("No se pudo exportar la copia 😕");
    }
  };

  /** Cambia la videoteca por la de una copia (archivo o Drive). Devuelve cuántos títulos;
      si no hay ninguno válido lanza, y lo que tenías se queda como estaba. */
  const applyBackup = (parsed) => {
    const items = Array.isArray(parsed) ? parsed : parsed?.library;
    if (!Array.isArray(items)) throw new Error("formato");
    const valid = items.filter(
      (i) => i && typeof i.title === "string" &&
        (i.type === "movie" || i.type === "series") && i.status in STATUS
    );
    if (valid.length === 0) throw new Error("vacío");
    const newIds = new Map(valid.map((i, idx) => [i.id, idx + 1]));
    const imported = valid.map((i, idx) => ({
      ...i,
      genre: i.genre ? genreES(i.genre) : i.genre,
      id: idx + 1,
      poster: i.poster || plainPoster(i.type),
      seasons: i.type === "series"
        ? (Array.isArray(i.seasons) && i.seasons.length ? i.seasons : [{ eps: 8, watched: 0 }])
        : undefined,
    }));
    nextId = imported.length + 1;
    setLib(imported);
    const isObj = (o) => o && typeof o === "object" && !Array.isArray(o);
    // la racha y el récord viajan con la copia (las exportadas hasta la 1.14 no los llevan)
    if (isObj(parsed.activity)) {
      const clean = Object.fromEntries(Object.entries(parsed.activity)
        .filter(([d, n]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(n) && n >= 0));
      setActivity(clean);
      saveImportant(ACT_KEY, clean);
    }
    // «Tu año»: la peli y la serie elegidas van por id, y al importar los ids cambian
    if (isObj(parsed.recap)) {
      for (const [year, r] of Object.entries(parsed.recap)) {
        if (/^\d{4}$/.test(year) && isObj(r)) saveRecap(year, { ...r, movie: newIds.get(r.movie), series: newIds.get(r.series) });
      }
    }
    return imported.length;
  };

  const importData = async (file) => {
    try {
      say(`📥 ${applyBackup(JSON.parse(await file.text()))} títulos importados`);
    } catch {
      say("⚠️ No se pudo leer el archivo");
    }
  };

  /* Copia semanal en Google Drive (src/drive.js), solo en la app de Android. */
  useEffect(() => {
    if (!driveSupported()) return undefined;
    const run = () => { if (document.visibilityState === "visible") saveIfDue(snapshot); };
    const t = setTimeout(run, 5000); // que abrir la app vaya primero
    document.addEventListener("visibilitychange", run);
    return () => { clearTimeout(t); document.removeEventListener("visibilitychange", run); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const drive = driveSupported() ? {
    on: async () => {
      const r = await enableDrive(snapshot());
      say(r.ok ? (r.empty ? "☁️ Activada: se guardará en cuanto añadas títulos" : "☁️ Copia guardada en tu Drive") : `⚠️ ${driveError(r.code)}`, r.ok ? 2600 : 4500);
      return r.ok;
    },
    off: async () => { disableDrive(); say("Copia semanal apagada. La que ya hay en tu Drive se queda."); },
    now: async () => {
      const r = await saveToDrive(snapshot(), { interactive: true });
      say(r.ok ? "☁️ Copia guardada en tu Drive" : `⚠️ ${driveError(r.code)}`, r.ok ? 2200 : 4500);
    },
    recover: () => setDriveOpen(true),
    toStats: () => setTab("stats"),
  } : null;
  const recoverFromDrive = async (copy) => {
    let n;
    try { n = applyBackup(await readDriveCopy(copy.id)); } catch (e) { return e.code || "error"; }
    try { localStorage.setItem(WELCOME_KEY, "1"); } catch { /* nada */ }
    markTourSeen(); // quien recupera su videoteca ya conoce la app
    setTourPending(false);
    keepSaving();
    setWelcome(false);
    setAskCountry(shouldAskCountry()); // se ha saltado la bienvenida, donde se elige
    setQuickStart(false);
    setDriveOpen(false);
    setTab("home");
    say(`🎉 Recuperada tu videoteca: ${plural(n, "título", "títulos")}`, 3500);
    return null;
  };

  const remove = (item) => {
    setLib((L) => L.filter((i) => i.id !== item.id));
    setDetailId(null);
    say(`«${item.title}» eliminada`);
  };

  return (
    <PosterCtx.Provider value={posters}>
    <div className="mx-auto flex min-h-dvh max-w-md flex-col bg-ink text-snow tab:max-w-5xl">
      {/* lo que sube al desplazar no se mezcla con la hora y la batería del móvil */}
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-20 h-[env(safe-area-inset-top)] bg-ink" data-testid="status-strip" />
      <main className="flex-1">
        {space !== "ok" && (
          <div role="alert" className="px-5 pt-[max(env(safe-area-inset-top),16px)]">
            <div className="rounded-3xl bg-red-400/10 p-4 ring-1 ring-red-300/40">
              <p className="text-sm font-bold text-snow">
                {space === "full" ? "⚠️ No queda sitio: lo último no se está guardando" : "⚠️ A Butaca le queda poco sitio"}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-fog">
                {space === "full"
                  ? "No cierres la app sin guardar una copia. Luego, borra títulos que no te interesen para hacer hueco."
                  : "Tienes una videoteca enorme. Guarda una copia por si acaso y escribe a Butaca para que lo ampliemos."}
              </p>
              <button onClick={exportData} className="mt-3 rounded-full bg-brass px-4 py-2 text-xs font-bold text-ink transition-transform active:scale-95">Guardar una copia</button>
            </div>
          </div>
        )}
        {tab === "home" && (
          <HomeView lib={lib} streak={streakOf(activity)}
            pausedNews={lib.filter((i) => i.status === "paused" && updates[posterKey(i)]).length}
            onAdvance={advance}
            onStart={(it) => { setStatus(it, "watching"); }}
            onOpen={setDetailId} onAdd={() => setAddOpen(true)}
            onPaused={() => { setSeriesTab("paused"); setTab("series"); }}
            onSurprise={surprise} onDiscover={openDiscover}
            onQuickStart={tmdbKey ? () => setQuickStart(true) : null}
            onNews={tmdbKey ? () => setNewsOpen(true) : null}
            onClub={lib.some((i) => i.status === "watchlist" || i.status === "watched") ? () => setClub({ start: null }) : null}
            // en Hoy, solo en fechas y hasta que lo hayas visto entero; luego queda en Stats
            recap={recapSeason() && !recapOpen && !loadRecap(recap.year).seen ? recapCard : null}
            drive={drive}
            tour={tourPending && !welcome ? { open: () => setTour("again"), dismiss: () => { markTourSeen(); setTourPending(false); say("Cuando quieras, la tienes en Stats"); } } : null} />
        )}
        {tab === "movie" && (
          <LibraryView lib={lib} type="movie" tab={movieTab || "watchlist"} onTab={setMovieTab} updates={updates}
            onOpen={setDetailId} onAdvance={advance} onResume={(it) => setStatus(it, "watching")} onRateMany={rateMany} onClub={() => setClub({ start: tab })} />
        )}
        {tab === "series" && (
          <LibraryView lib={lib} type="series" tab={seriesTab} onTab={setSeriesTab} updates={updates}
            onOpen={setDetailId} onAdvance={advance} onResume={(it) => setStatus(it, "watching")} onRateMany={rateMany} onClub={() => setClub({ start: tab })} />
        )}
        {tab === "stats" && (
          <StatsView lib={lib} activity={activity} tmdbKey={tmdbKey} country={country} also={also} onCountry={changeCountry} onAlso={changeAlso} onSaveKey={saveKey} onReset={resetData}
            onExport={exportData} onImport={importData} onReview={() => setReviewOpen(true)}
            recap={recapCard} alerts={tmdbKey ? alerts : null} drive={drive} onTour={() => setTour("again")} />
        )}
      </main>

      <TabBar tab={tab} onTab={goTab} onAdd={() => setAddOpen(true)} />

      {addOpen && (
        <AddSheet lib={lib} tmdbKey={tmdbKey} onClose={() => setAddOpen(false)}
          onAdd={addFromCatalog} onPreview={openFromSearch} />
      )}
      {deck && (
        <DiscoverDeck cards={deck.cards} left={deckLeft} canLoadMore={!!tmdbKey}
          busy={deckBusy} canUndo={!!lastDeck} onUndo={undoDeckDecision}
          reopenIn={Math.max(1, Math.ceil((deckQuota.start + DECK_WINDOW_MS - Date.now()) / 36e5))}
          onDecide={deckDecide} onInfo={openFromSearch} onLoadMore={() => deckMore()} onClose={() => setDeck(null)} />
      )}
      {recapOpen && (
        <YearRecap
          recap={recap}
          doubtful={doubtfulSeen(lib).filter((d) => new Date(seenAt(d.item)).getFullYear() === recap.year).length}
          onReview={() => setReviewOpen(true)}
          onShare={doShareRecap}
          onClose={() => setRecapOpen(false)}
        />
      )}
      {reviewOpen && (
        <SeenReview lib={lib} onClose={() => setReviewOpen(false)} onSave={saveReview} />
      )}
      {club && (
        <Videoclub lib={lib} start={club.start} kit={clubKit}
          onTake={(it) => { setStatus(it, "watching"); say(`📼 Te la llevas: «${it.title}»`); }}
          onSheet={(it) => setDetailId(it.id)}
          onAdd={() => { setClub(null); setAddOpen(true); }}
          onClose={() => setClub(null)} />
      )}
      {newsOpen && (
        <NewsView lib={lib} tmdbKey={tmdbKey} alerts={alerts} country={country} also={also} onCountry={changeCountry} onAlso={changeAlso} onOpen={openFromSearch} onClose={() => setNewsOpen(false)} />
      )}
      {detail && (
        <DetailSheet
          item={detail}
          alerts={alerts}
          extras={detail.tmdbId ? extras[`${detail.type}:${detail.tmdbId}`] : undefined}
          update={updates[posterKey(detail)]}
          onApplyUpdate={applyUpdate}
          onNote={(it, text) => patch(it.id, (i) => ({ ...i, note: text }))}
          onShare={doShare}
          onClose={() => setDetailId(null)}
          onSetStatus={setStatus}
          onSetEpisode={setEpisode}
          onEpisodeDate={showEpisodeDate}
          onAdvance={advance}
          onRate={(it, n) => patch(it.id, (i) => ({ ...i, rating: n }))}
          onSeen={(it, when) => {
            setSeen(it.id, when);
            say(when === "past" ? "🗂️ Apuntada como de antes" : "📅 Fecha cambiada");
          }}
          onRewatch={rewatch}
          onRemove={remove}
        />
      )}
      {preview && (
        <DetailSheet
          item={preview}
          preview
          extras={preview.tmdbId ? extras[`${preview.type}:${preview.tmdbId}`] : undefined}
          onClose={() => setPreview(null)}
          onSetStatus={(it, s) => adopt(it, s)}
          onSetEpisode={adoptEpisode}
          onEpisodeDate={showEpisodeDate}
          onAdvance={() => {}}
          onRate={() => {}}
          onRewatch={() => {}}
          onRemove={() => {}}
        />
      )}

      {welcome && lib.length === 0 && (
        <Welcome onRecover={driveSupported() ? () => setDriveOpen(true) : null} onEnter={(code) => {
          try { localStorage.setItem(WELCOME_KEY, "1"); } catch { /* nada */ }
          changeCountry(code, { quiet: true });
          setWelcome(false);
          setTour("first");
        }} />
      )}

      {askCountry && !(welcome && lib.length === 0) && (
        <CountryAsk
          onPick={(code) => { setAskCountry(false); changeCountry(code); }}
          onClose={() => { countryAsked(); setAskCountry(false); }}
        />
      )}

      {tour && (
        <Tour onDone={() => {
          markTourSeen();
          setTourPending(false);
          setTour(null);
          if (tour === "first" && tmdbKey) setQuickStart(true); // sin TMDB no hay carátulas que tocar
        }} />
      )}

      {driveOpen && (
        <DriveRestore current={lib.length} onPick={recoverFromDrive} onClose={() => setDriveOpen(false)} />
      )}

      {rating && (
        <RateMany
          items={rating.ids.map((id) => lib.find((i) => i.id === id)).filter(Boolean)}
          onRate={(it, n) => patch(it.id, (i) => ({ ...i, rating: n }))}
          onClose={closeRating}
        />
      )}

      {quickStart && (
        <QuickStart
          apiKey={tmdbKey}
          onDone={addStarter}
          onSkip={() => setQuickStart(false)}
        />
      )}

      {toast && (
        <div key={toast.key} style={{ "--toast-ms": `${toast.ms}ms` }} className={`animate-toast fixed inset-x-0 bottom-24 z-50 flex justify-center px-6 ${toast.rateId ? "" : "pointer-events-none"}`}>
          <div className="flex flex-col items-center gap-2 rounded-3xl bg-panel2 px-4 py-2.5 text-sm font-semibold text-snow shadow-2xl shadow-black/50 ring-1 ring-brass/30">
            <p>{toast.msg}</p>
            {toast.rateId && (
              <Stars
                value={0}
                onChange={(n) => {
                  patch(toast.rateId, (i) => ({ ...i, rating: n }));
                  say(`${"★".repeat(n)} ¡Apuntada!`);
                }}
              />
            )}
            {toast.past && (
              <button
                onClick={() => {
                  const it = libRef.current.find((i) => i.id === toast.rateId);
                  setSeen(toast.rateId, "now");
                  if (it) sayRate(`✓ «${it.title}» · vista hoy`, it.id);
                }}
                className="text-xs font-bold text-brass underline-offset-2 active:underline"
              >
                ¿La acabas de ver? Ponle fecha de hoy
              </button>
            )}
          </div>
        </div>
      )}
    </div>
    </PosterCtx.Provider>
  );
}
