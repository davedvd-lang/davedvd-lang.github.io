// Videoclub: tu videoteca como las tiendas de antes (idea del usuario: «que digas: oh, a ver
// qué tengo en el videoclub»). Dos planos:
//   1. La tienda: estanterías por género con las cajas de pie.
//   2. La caja en la mano: pasas las de esa estantería, abajo pone cuál es, y al tocarla
//      se da la vuelta y se lee la carátula de atrás.
// Lo que hay que saber de la videoteca (carátulas, fechas…) llega por `kit`, desde App.jsx.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Dices, FileText, Play, RotateCw, Star, X } from "lucide-react";
import { useBackLayer } from "./back.js";
import { countryName } from "./country.js";

/* ---------- qué va en cada estantería ---------- */

/** Número fijo entre 0 y 1 para un texto: el mismo texto da siempre el mismo. */
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

// (lo que se añadió sin completar lleva «Película · TMDB», que no es un género)
const genresOf = (i) => (i.genre || "").split("·").map((g) => g.trim()).filter((g) => g && !/^(Película|Serie|TMDB)$/.test(g));
const episodes = (i) => (i.seasons || []).reduce((n, s) => n + s.eps, 0);
const byTitle = new Intl.Collator("es").compare; // (localeCompare con miles de títulos tarda el triple)
const FEW = 10;       // con tan pocas no se reparten por géneros: una estantería y ya
const MIN_SHELF = 3;  // un género con menos va a «Rarezas»

/** Reparte los títulos. Los de cada género salen barajados con la fecha de hoy: durante el
    día no se mueven, y mañana verás de cara otros distintos (los olvidados también). */
export function buildShelves(items, { stock, type, today, notOut, seenAt }) {
  // (cada estantería con su baraja: una peli de dos géneros no sale la primera en las dos)
  const shuffle = (id, list) => list.map((i) => [hash(`${today}|${id}|${i.tmdbId || i.title}`), i])
    .sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const soon = stock === "watchlist" ? items.filter(notOut).sort((a, b) => a.released.localeCompare(b.released)) : [];
  const here = soon.length ? items.filter((i) => !notOut(i)) : items;
  const recent = (when) => [...here].sort((a, b) => when(b) - when(a));
  const shelves = [];
  const put = (id, name, list, tone, min = 1) => { if (list.length >= min) shelves.push({ id, name, list, tone }); };

  if (here.length <= FEW) {
    put("todas", "En la estantería", recent((i) => i.addedAt || 0), "nuevo");
  } else {
    if (stock === "watched") {
      put("mejores", "Las mejores", shuffle("mejores", here.filter((i) => i.rating === 5)), "nuevo", MIN_SHELF);
      put("devueltas", "Recién devueltas", recent(seenAt).filter(seenAt).slice(0, 20), "nuevo", MIN_SHELF);
    } else {
      put("llegadas", "Recién llegadas", recent((i) => i.addedAt || 0).slice(0, 20), "nuevo");
      put("cortas", type === "movie" ? "Para una noche corta" : "Se ven en un finde",
        shuffle("cortas", here.filter((i) => (type === "movie" ? i.runtime > 0 && i.runtime <= 95 : episodes(i) > 0 && episodes(i) <= 8))), "nuevo", MIN_SHELF);
    }
    const byGenre = new Map();
    for (const i of here) for (const g of new Set(genresOf(i))) (byGenre.get(g) || byGenre.set(g, []).get(g)).push(i);
    const big = [...byGenre].filter(([, l]) => l.length >= MIN_SHELF).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "es"));
    for (const [g, l] of big) put(`g:${g}`, g, shuffle(g, l));
    const placed = new Set(big.flatMap(([, l]) => l));
    put("rarezas", "Rarezas", shuffle("rarezas", here.filter((i) => !placed.has(i))));
    put("az", "Todas, de la A a la Z", [...here].sort((a, b) => byTitle(a.title, b.title)));
  }
  put("reservadas", "Aún no han salido", soon, "luego");
  return shelves;
}

/* ---------- la carátula ---------- */

/** Colores de una caja sin carátula: los suyos, o unos fijos sacados del título (si no, media
    estantería saldría del mismo gris). */
function tint(item) {
  const p = item.poster;
  if (p && p.from !== "#3b4863") return [p.from, p.to];
  const h = Math.round(hash(item.title) * 360);
  return [`hsl(${h} 45% 38%)`, `hsl(${(h + 25) % 360} 45% 11%)`];
}

const load = (src) => new Promise((ok, no) => {
  const img = new Image();
  img.onload = () => ok(img);
  img.onerror = no;
  img.src = src;
});

/** La carátula hecha un borrón, en un lienzo diminuto que luego se estira. Se pinta UNA vez:
    con `filter: blur()` el móvil lo recalculaba sin parar y se notaba al pasar deprisa. */
function smudge(canvas, item, img, dim = 0) {
  const { width: w, height: h } = canvas;
  const c = canvas.getContext("2d");
  if (!c) return canvas;
  const g = c.createLinearGradient(0, 0, 0, h);
  tint(item).forEach((color, i) => g.addColorStop(i, color));
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  if (img) {
    const k = Math.max(w / img.naturalWidth, h / img.naturalHeight) * 1.25;
    c.filter = "blur(3px) saturate(1.6)";
    c.drawImage(img, (w - img.naturalWidth * k) / 2, (h - img.naturalHeight * k) * 0.4, img.naturalWidth * k, img.naturalHeight * k);
    c.filter = "none";
  }
  c.fillStyle = `rgba(6,5,9,${dim})`;
  c.fillRect(0, 0, w, h);
  return canvas;
}

/** El fondo de la caja en la mano, ya con su penumbra: una sola capa en vez de tres. */
function backdrop(item, img) {
  const blank = () => Object.assign(document.createElement("canvas"), { width: 40, height: 80 });
  const canvas = blank();
  const c = canvas.getContext("2d");
  if (!c) return canvas;
  const { width: w, height: h } = canvas;
  c.fillStyle = "#0c0a10";
  c.fillRect(0, 0, w, h);
  c.globalAlpha = 0.42;
  c.drawImage(smudge(blank(), item, img), 0, 0);
  c.globalAlpha = 1;
  c.translate(w * 0.5, h * 0.38);
  c.scale(w * 0.75, h * 0.55);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, "rgba(6,5,9,0)");
  g.addColorStop(1, "rgba(6,5,9,.82)");
  c.fillStyle = g;
  c.fillRect(-2, -2, 4, 4);
  return canvas;
}

function Cover({ item, src, sharp, near }) {
  const [bad, setBad] = useState("");
  const [from, to] = tint(item);
  const big = sharp && src?.includes("/t/p/w342/") ? src.replace("/t/p/w342/", "/t/p/w500/") : null;
  return (
    <span className="vc-cover" style={{ background: `linear-gradient(165deg, ${from}, ${to} 88%)` }}>
      <span className="vc-made" aria-hidden>
        <span className="vc-made-emoji">{item.poster?.emoji}</span>
        <span className="vc-made-title">{item.title}</span>
      </span>
      {src && bad !== src && (
        <img src={src} alt="" loading={near ? "eager" : "lazy"} decoding="async" draggable={false} onError={() => setBad(src)} />
      )}
      {big && <img src={big} alt="" decoding="async" draggable={false} onError={(e) => e.currentTarget.remove()} />}
    </span>
  );
}

const spineArt = (item, src) => {
  const [from, to] = tint(item);
  return { backgroundImage: `linear-gradient(rgba(8,8,14,.34), rgba(8,8,14,.5))${src ? `, url("${src}")` : ""}, linear-gradient(${from}, ${to})` };
};

/** Pegatinas de la caja: tu nota, o que es de hace nada. */
function Sticker({ item, fresh }) {
  if (item.status === "watched" && item.rating) return <span className="vc-price" aria-hidden>{item.rating}★</span>;
  if (fresh(item)) return <span className="vc-burst" aria-hidden>¡Nueva!</span>;
  return null;
}

/* ---------- 1. la tienda ---------- */

function Shelf({ shelf, kit, onPick }) {
  const { list } = shelf;
  const [n, setN] = useState(16); // las cajas se van poniendo al acercarse al final
  const more = (e) => {
    const el = e.currentTarget;
    if (n < list.length && el.scrollLeft + el.clientWidth * 2.5 > el.scrollWidth) setN(n + 16);
  };
  return (
    <section className="vc-shelf" aria-label={shelf.name}>
      <div className="vc-row no-scrollbar" onScroll={more}>
        {list.slice(0, n).map((it, i) => (
          <button key={it.id} className="vc-box" aria-label={it.title} onClick={(e) => onPick(shelf, i, e.currentTarget.getBoundingClientRect())}>
            <Cover item={it} src={kit.cover(it)} />
            <Sticker item={it} fresh={kit.fresh} />
          </button>
        ))}
      </div>
      <button className="vc-rail" onClick={() => onPick(shelf, 0, null)} aria-label={`Ver la estantería ${shelf.name}`}>
        <span className={`vc-card ${shelf.tone ? `vc-card-${shelf.tone}` : ""}`}>{shelf.name}</span>
        <span className="vc-count">{list.length}<ChevronRight size={14} aria-hidden /></span>
      </button>
    </section>
  );
}

function Choice({ options, value, onChange, label }) {
  return (
    <div className="flex rounded-full bg-black/40 p-1 ring-1 ring-white/10" role="group" aria-label={label}>
      {options.map(([k, text]) => (
        <button key={k} onClick={() => onChange(k)} aria-pressed={value === k}
          className={`rounded-full px-3.5 py-2 text-[13px] font-bold transition-colors ${value === k ? "bg-brass text-ink" : "text-snow/70"}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

export default function Videoclub({ lib, start, kit, onTake, onSheet, onAdd, onClose }) {
  useBackLayer(true, onClose);
  const count = (t, s) => lib.filter((i) => i.type === t && i.status === s).length;
  const [type, setType] = useState(() => start || (count("movie", "watchlist") + count("movie", "watched") ? "movie" : "series"));
  const [stock, setStock] = useState(() => (count(type, "watchlist") || !count(type, "watched") ? "watchlist" : "watched"));
  const [hand, setHand] = useState(null); // { name, ids, at, from }
  const items = useMemo(() => lib.filter((i) => i.type === type && i.status === stock), [lib, type, stock]);
  const shelves = useMemo(
    () => buildShelves(items, { stock, type, today: kit.today, notOut: kit.notOut, seenAt: kit.seenAt }),
    [items, stock, type, kit.today, kit.notOut, kit.seenAt],
  );
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  // la que te llevas deja su hueco, y las demás siguen en el mismo orden
  const held = hand && hand.ids.map((id) => byId.get(id)).filter(Boolean);
  const emptied = !!hand && !held.length;
  useEffect(() => { if (emptied) setHand(null); }, [emptied]);
  const things = type === "movie" ? ["peli", "pelis"] : ["serie", "series"];

  return (
    <div className="vc" role="dialog" aria-modal="true" aria-label="Videoclub">
      <div className="vc-shop no-scrollbar" inert={!!held?.length}>
        <header className="vc-front-door">
          <div className="flex items-start justify-between">
            <h2 className="vc-neon">Videoclub</h2>
            <button onClick={onClose} aria-label="Salir del videoclub"
              className="mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/40 text-snow ring-1 ring-white/10 transition-transform active:scale-90">
              <X size={19} />
            </button>
          </div>
          <p className="mt-2 text-[13px] text-snow/70">
            {stock === "watched"
              ? `${items.length} ${things[items.length === 1 ? 0 : 1]} en tu colección`
              : items.length ? `${items.length} ${things[items.length === 1 ? 0 : 1]} esperándote. Coge la que quieras` : "Abierto a todas horas"}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Choice label="Qué ver" value={type} onChange={setType} options={[["movie", "Pelis"], ["series", "Series"]]} />
            <Choice label="Cuáles" value={stock} onChange={setStock} options={[["watchlist", "Por ver"], ["watched", "Vistas"]]} />
          </div>
        </header>

        {shelves.length ? (
          <div className="vc-wall" key={`${type}-${stock}`} data-solo={shelves.length === 1}>
            {shelves.map((s) => (
              <Shelf key={s.id} shelf={s} kit={kit}
                onPick={(shelf, at, from) => setHand({ name: shelf.name, ids: shelf.list.map((i) => i.id), at, from })} />
            ))}
          </div>
        ) : (
          <div className="px-8 pt-16 text-center">
            <div className="vc-rail vc-rail-bare" aria-hidden />
            <p className="mt-8 text-base font-bold text-snow">Esta estantería está vacía</p>
            <p className="mt-1.5 text-sm leading-relaxed text-snow/70">
              {stock === "watched" ? `Aquí irán las ${things[1]} que vayas viendo.` : `Lo que apuntes en «Por ver» aparecerá aquí.`}
            </p>
            <button onClick={onAdd} className="mt-5 rounded-full bg-brass px-5 py-3 text-sm font-bold text-ink transition-transform active:scale-95">
              Añadir {things[1]}
            </button>
          </div>
        )}
      </div>

      <div className="vc-sky" aria-hidden />
      {held?.length > 0 && (
        <Hand name={hand.name} list={held} at={hand.at} from={hand.from} stock={stock} kit={kit}
          onTake={onTake} onSheet={onSheet} onClose={() => setHand(null)} />
      )}
    </div>
  );
}

/* ---------- 2. la caja en la mano ---------- */

const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const SPINE = 24; // ancho de cada lomo en la balda de abajo

function Hand({ name, list, at, from, stock, kit, onTake, onSheet, onClose }) {
  useBackLayer(true, onClose);
  const last = list.length - 1;
  const [idx, setIdx] = useState(clamp(at, 0, last));
  const [flipped, setFlipped] = useState(false);
  const [wide, setWide] = useState(() => window.innerWidth);
  const pos = useRef(idx);        // por dónde vas, con decimales: lo mueve el dedo
  const shown = useRef(idx);
  const raf = useRef(0);
  const cases = useRef(new Map());
  const stage = useRef(null);
  const strip = useRef(null);
  const busy = useRef(false);     // la caja que te llevas está saliendo
  const item = list[Math.min(idx, last)];

  /* Coloca cajas y lomos según `pos`, sin pasar por React: así el gesto va a la velocidad
     del dedo aunque haya mil títulos (solo existen los que se ven). */
  const caseW = useRef(0);        // ancho de una caja: medirlo en cada fotograma frena
  const width = () => (caseW.current ||= stage.current?.firstElementChild?.offsetWidth || 0) || 260;
  const place = () => {
    const w = width();
    for (const [i, el] of cases.current) {
      const d = i - pos.current;
      const near = clamp(d, -1, 1);
      const far = d - near;
      el.style.transform = `translateX(${near * w * 0.66 + far * w * 0.26}px) translateZ(${-Math.abs(near) * w * 0.55 - Math.abs(far) * w * 0.12}px) rotateY(${-near * 62}deg)`;
      el.style.zIndex = 50 - Math.round(Math.abs(d) * 4);
      el.style.opacity = clamp(3.6 - Math.abs(d), 0, 1);
      if (el.shade) el.shade.style.opacity = clamp(Math.abs(d) * 0.4, 0, 0.62);
    }
    if (strip.current) strip.current.style.transform = `translateX(${-(pos.current + 0.5) * SPINE}px)`;
  };
  const move = (p) => {
    pos.current = clamp(p, -0.35, last + 0.35); // en las puntas cede un poco y vuelve
    const i = clamp(Math.round(pos.current), 0, last);
    if (i !== shown.current) { shown.current = i; setIdx(i); setFlipped(false); }
    place();
  };
  const glide = (to, ms = 380) => {
    cancelAnimationFrame(raf.current);
    const target = clamp(to, 0, last);
    if (calm()) { move(target); return; }
    const p0 = pos.current;
    const t0 = performance.now();
    const step = (t) => {
      const k = clamp((t - t0) / ms, 0, 1);
      move(p0 + (target - p0) * (1 - (1 - k) ** 3));
      if (k < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };
  useLayoutEffect(place); // las cajas que acaban de aparecer, a su sitio
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  useEffect(() => { if (idx > last) { shown.current = last; setIdx(last); glide(last); } }, [last]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const f = () => { caseW.current = 0; setWide(window.innerWidth); place(); };
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);

  // de la estantería a la mano: sale de donde la has tocado
  useLayoutEffect(() => {
    const el = cases.current.get(shown.current)?.firstElementChild;
    if (!from || !el || calm()) return;
    const c = el.getBoundingClientRect();
    if (!c.width) return;
    el.animate([
      { transform: `translate(${from.left + from.width / 2 - c.left - c.width / 2}px, ${from.top + from.height / 2 - c.top - c.height / 2}px) scale(${from.width / c.width})` },
      { transform: "none" },
    ], { duration: 460, easing: "cubic-bezier(.2,.85,.25,1)" });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* Arrastrar: en las cajas, media caja = una; en los lomos, un lomo = una (para ir rápido).
     Un toque sin arrastre es para la que tocas. */
  const drag = useRef(null);
  const grab = (unit) => ({
    onPointerDown: (e) => {
      if (busy.current) return;
      cancelAnimationFrame(raf.current);
      drag.current = { x: e.clientX, p: pos.current, unit: unit(), moved: false, trail: [[e.timeStamp, e.clientX]] };
    },
    onPointerMove: (e) => {
      const g = drag.current;
      if (!g) return;
      const dx = e.clientX - g.x;
      if (!g.moved && Math.abs(dx) < 7) return;
      if (!g.moved) { g.moved = true; g.x = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); return; }
      g.trail = [...g.trail.filter(([t]) => e.timeStamp - t < 90), [e.timeStamp, e.clientX]];
      move(g.p - dx / g.unit);
    },
    onPointerUp: (e) => {
      const g = drag.current;
      drag.current = null;
      if (!g) return;
      if (!g.moved) {
        const hit = e.target.closest?.("[data-i]");
        const i = hit ? Number(hit.dataset.i) : shown.current;
        if (hit && i === shown.current && hit.dataset.kind === "caja") { glide(i, 200); setFlipped((f) => !f); } else glide(i);
        return;
      }
      // impulso: solo lo que se movía justo antes de soltar (si paras y sueltas, ahí se queda)
      const [t, x] = g.trail.find(([at]) => e.timeStamp - at < 90) || [0, e.clientX];
      const speed = (e.clientX - x) / Math.max(16, e.timeStamp - t); // px por ms
      const to = Math.round(pos.current - (speed * 190) / g.unit);
      glide(to, 380 + Math.min(500, Math.abs(to - pos.current) * 40));
    },
    onPointerCancel: () => { drag.current = null; glide(shown.current); },
  });
  const onCases = grab(() => width() * 0.5);
  const onSpines = grab(() => SPINE);

  useEffect(() => {
    const f = (e) => {
      if (e.key === "ArrowRight") glide(shown.current + 1);
      if (e.key === "ArrowLeft") glide(shown.current - 1);
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }); // cada vez: `glide` mira la lista de ahora

  // «que elija el dependiente»: pasan unas cuantas a toda velocidad y se para en una
  const lucky = () => {
    if (last < 1 || busy.current) return;
    let to = Math.floor(Math.random() * last);
    if (to >= shown.current) to++;
    const run = Math.min(16, Math.max(to, last - to)); // aunque esté a mil cajas, solo recorre 16
    const left = to - run >= 0;
    if (!calm()) { cancelAnimationFrame(raf.current); move(left ? to - run : to + run); }
    glide(to, 1700);
  };

  const take = () => {
    const el = cases.current.get(shown.current)?.firstElementChild;
    if (busy.current) return;
    const go = () => { setFlipped(false); onTake(item); }; // la siguiente, de frente
    if (!el || calm()) { go(); return; }
    busy.current = true;
    const out = el.animate([{ transform: "none", opacity: 1 }, { transform: "translateY(6%) scale(1.04)", opacity: 1, offset: 0.3 }, { transform: "translateY(-125%) rotate(7deg)", opacity: 0 }],
      { duration: 520, easing: "cubic-bezier(.5,0,.7,.4)", fill: "forwards" });
    out.onfinish = () => { busy.current = false; go(); out.cancel(); };
  };

  const turn = () => setFlipped((f) => !f);
  useEffect(() => { if (flipped) kit.peek(item); }, [flipped, item, kit]);

  // lo que cuesta (resplandor de fondo, carátula grande) cambia al parar, no con cada caja que pasa
  const [glow, setGlow] = useState(item);
  useEffect(() => { const t = setTimeout(() => setGlow(item), 240); return () => clearTimeout(t); }, [item]);
  // y las carátulas de las que vienen se van pidiendo antes de que lleguen
  useEffect(() => {
    for (let d = 3; d <= 10; d++) for (const it of [list[idx + d], list[idx - d]]) {
      const src = it && kit.cover(it);
      if (src) new Image().src = src;
    }
  }, [idx]); // eslint-disable-line react-hooks/exhaustive-deps

  const around = Math.ceil(wide / SPINE / 2) + 12;
  const window_ = (r) => list.map((_, i) => i).slice(Math.max(0, idx - r), idx + r + 1);
  const waiting = stock === "watchlist";
  const reserved = waiting && kit.notOut(item);
  const facts = [item.year, kit.length(item), ...genresOf(item)].filter(Boolean).join(" · ");

  return (
    <div className="vc-hand" role="group" aria-label={`Estantería ${name}`}>
      <Glow item={glow} src={kit.cover(glow)} />
      <div className="vc-hand-top">
        <button onClick={onClose} aria-label="Volver a las estanterías"
          className="flex h-11 items-center gap-1 rounded-full bg-black/40 pl-2 pr-4 text-sm font-bold text-snow ring-1 ring-white/10 transition-transform active:scale-95">
          <ChevronLeft size={19} /> <span className="max-w-[9.5rem] truncate">{name}</span>
        </button>
        {last > 0 && (
          <button onClick={lucky} aria-label="Que elija el dependiente"
            className="flex h-11 items-center gap-2 rounded-full bg-black/40 px-4 text-sm font-bold text-snow ring-1 ring-white/10 transition-transform active:scale-95">
            <Dices size={17} className="text-brass" /> Elige tú
          </button>
        )}
      </div>

      <div className="vc-stage" ref={stage} {...onCases}>
        <div className="vc-size" aria-hidden />
        {window_(wide < 640 ? 3 : 4).map((i) => {
          const it = list[i];
          const mid = i === idx;
          return (
            <div key={it.id} className="vc-case" data-i={i} data-kind="caja" ref={(el) => { if (el) { el.shade = el.querySelector(".vc-shade"); cases.current.set(i, el); } return () => { if (cases.current.get(i) === el) cases.current.delete(i); }; }}>
              <Case item={it} src={kit.cover(it)} fresh={kit.fresh} flipped={mid && flipped} settled={it === glow} info={mid ? kit.info(it) : undefined} />
            </div>
          );
        })}
      </div>

      <div className="vc-below">
        <div className="vc-name" key={item.id} aria-live="polite">
          <p className="line-clamp-2 text-balance text-[22px] font-extrabold leading-tight tracking-tight text-snow">{item.title}</p>
          <p className="mt-1 truncate text-[13px] text-snow/70">{facts}</p>
          {item.status === "watched" && item.rating ? (
            <p className="mt-1.5 flex justify-center gap-0.5" aria-label={`Tu nota: ${item.rating} de 5`}>
              {[1, 2, 3, 4, 5].map((n) => <Star key={n} size={15} className={n <= item.rating ? "fill-brass text-brass" : "text-snow/30"} />)}
            </p>
          ) : null}
        </div>
        <div className="flex items-center justify-center gap-2.5 px-5">
          <button onClick={turn} aria-pressed={flipped} aria-label={flipped ? "Ver la carátula" : "Darle la vuelta"} className="vc-tool"><RotateCw size={18} /></button>
          {waiting ? (
            <button onClick={take} disabled={reserved}
              className="flex h-13 min-w-44 items-center justify-center gap-2 rounded-full bg-brass px-6 text-[15px] font-bold text-ink transition-transform active:scale-95 disabled:bg-white/10 disabled:text-snow/70">
              {reserved ? kit.length(item).replace(/^s/, "S") : <><Play size={16} className="fill-ink" /> Me la llevo</>}
            </button>
          ) : (
            <button onClick={() => onSheet(item)} className="flex h-13 min-w-44 items-center justify-center gap-2 rounded-full bg-brass px-6 text-[15px] font-bold text-ink transition-transform active:scale-95">
              <FileText size={17} /> Ver su ficha
            </button>
          )}
          {waiting && <button onClick={() => onSheet(item)} aria-label="Ver su ficha" className="vc-tool"><FileText size={18} /></button>}
        </div>
      </div>

      <div className="vc-spines" {...onSpines}>
        <div className="vc-spines-row" ref={strip} aria-hidden>
          {window_(around).map((i) => {
            const it = list[i];
            return <Spine key={it.id} item={it} src={kit.cover(it)} i={i} on={i === idx} />;
          })}
        </div>
        <div className="vc-rail vc-rail-hand"><span className="vc-count">{idx + 1} de {list.length}</span></div>
      </div>
    </div>
  );
}

/* La caja y el lomo, con memo: al pasar deprisa solo se rehacen los que cambian. */
const Case = memo(function Case({ item, src, fresh, flipped, settled, info }) {
  const [turned, setTurned] = useState(false); // el dorso se monta la primera vez que se gira
  if (flipped && !turned) setTurned(true);
  return (
    <div className="vc-lift">
      <div className="vc-turn" data-flipped={flipped}>
        <div className="vc-face vc-front">
          <Cover item={item} src={src} sharp={settled} near />
          <Sticker item={item} fresh={fresh} />
          <span className="vc-shade" />
        </div>
        <div className="vc-face vc-side vc-spine" style={spineArt(item, src)}><span>{item.title}</span></div>
        <div className="vc-face vc-side vc-edge" />
        <div className="vc-face vc-back" aria-hidden={!flipped}>
          {turned && <BackCover item={item} src={src} info={info} />}
        </div>
      </div>
    </div>
  );
});

const Spine = memo(function Spine({ item, src, i, on }) {
  return (
    <div data-i={i} data-kind="lomo" className="vc-lomo" data-on={on} style={{ left: i * SPINE, height: `${86 + Math.round(hash(item.title) * 12)}%` }}>
      <span className="vc-lomo-art" style={spineArt(item, src)} />
      <span className="vc-lomo-text">{item.title}</span>
    </div>
  );
});

/* El resplandor del fondo. El color nuevo aparece ENCIMA del anterior, que no se quita hasta
   quedar tapado: antes se quitaba primero y, pasando deprisa, el fondo parpadeaba en negro. */
function Glow({ item, src }) {
  const box = useRef(null);
  useEffect(() => {
    let gone = false;
    const show = (img) => {
      if (gone || !box.current) return;
      const canvas = backdrop(item, img);
      const older = [...box.current.children];
      box.current.append(canvas);
      const clean = () => older.forEach((c) => c.remove());
      if (calm()) clean();
      else canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, easing: "ease-out" }).onfinish = clean;
    };
    if (src) load(src).then(show, () => show(null)); else show(null);
    return () => { gone = true; };
  }, [item.id, src]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="vc-glow" ref={box} aria-hidden />;
}

/* La carátula de atrás: sinopsis, quién sale y dónde verla, como en las cajas de verdad. */
function BackCover({ item, src, info }) {
  const box = useRef(null);
  const art = useRef(null);
  useLayoutEffect(() => {
    smudge(art.current, item, null, 0.58);
    if (src) load(src).then((img) => art.current && smudge(art.current, item, img, 0.58), () => {});
  }, [item, src]);
  const synopsis = item.synopsis || info?.synopsis;
  const [lines, setLines] = useState(8);
  useLayoutEffect(() => {
    if (box.current) setLines(Math.max(3, Math.floor(box.current.clientHeight / parseFloat(getComputedStyle(box.current).lineHeight))));
  }, [synopsis, info]);
  const rows = [
    [item.type === "movie" ? "Dirige" : "De", info?.director],
    ["Con", info?.cast?.slice(0, 3).join(", ")],
    ["En", info?.providers?.slice(0, 2).join(" y ")
      || (info?.also?.providers.length ? `${info.also.providers.slice(0, 2).join(" y ")} (${countryName(info.also.code)})` : "")],
  ].filter(([, v]) => v);
  const bars = Array.from({ length: 34 }, (_, i) => 1 + Math.floor(hash(`${item.title}${i}`) * 3));
  return (
    <div className="vc-back-in">
      <canvas className="vc-back-art" ref={art} width="40" height="60" aria-hidden />
      <p className="vc-back-title">{item.title}</p>
      <div className="vc-back-text" ref={box}>
        <p style={{ WebkitLineClamp: lines }}>{synopsis || "Sin sinopsis. A veces se elegía por la carátula y punto."}</p>
      </div>
      <dl>
        {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <div className="vc-back-foot" aria-hidden>
        <span className="vc-bars">{bars.map((b, i) => <i key={i} style={{ width: b, marginRight: 1 + (b % 2) }} />)}</span>
        <span className="vc-rewind">Por favor,<br />rebobínela</span>
      </div>
    </div>
  );
}
