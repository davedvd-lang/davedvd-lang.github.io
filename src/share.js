// Tarjeta «Acabo de verla» para compartir: canvas → compartir nativo (app),
// Web Share (móvil web) o PNG (descarga en escritorio).

import { shareBlob } from "./native.js";

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function loadImage(url) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.crossOrigin = "anonymous"; // TMDB/TVmaze sirven CORS; si no, caemos al degradado
    img.onload = () => res(img);
    img.onerror = rej;
    setTimeout(rej, 4000);
    img.src = url;
  });
}

const font = (px, weight = 700) => `${weight} ${px}px system-ui, -apple-system, "Segoe UI", sans-serif`;

/** Póster con esquinas redondas; si no hay carátula que el canvas pueda pintar, su emoji. */
async function paintPoster(ctx, item, urls, x, y, w, h, r) {
  roundRect(ctx, x, y, w, h, r);
  ctx.save();
  ctx.clip();
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, item.poster.from);
  g.addColorStop(1, item.poster.to);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  // probamos cada fuente de carátula: la primera que el canvas pueda pintar, gana
  let painted = false;
  for (const url of urls.filter(Boolean)) {
    try {
      const img = await loadImage(url.replace("/t/p/w342", "/t/p/w500"));
      const scale = Math.max(w / img.width, h / img.height);
      const iw = img.width * scale, ih = img.height * scale;
      ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
      painted = true;
      break;
    } catch { /* siguiente candidata */ }
  }
  if (!painted) {
    const px = Math.round(w * 0.385);
    ctx.font = `${px}px system-ui`;
    ctx.textAlign = "center";
    ctx.fillText(item.poster.emoji, x + w / 2, y + h / 2 + px * 0.35);
  }
  ctx.restore();
  // borde sutil sobre el póster
  roundRect(ctx, x, y, w, h, r);
  ctx.strokeStyle = "rgba(244,180,62,0.35)";
  ctx.lineWidth = 4;
  ctx.stroke();
}

/** `tagline`: texto ámbar para lo no terminado — «▶ Voy por T2·E6» (en curso)
    o «✨ ¡Qué buena pinta!» (por ver). `shareTitle`: texto del Web Share. */
export async function shareCard(item, posterUrls = [], tagline = null, shareTitle = null) {
  const W = 1080, H = 1350;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#0b0e16";
  ctx.fillRect(0, 0, W, H);

  // póster vertical 2:3 centrado, como en el cine
  const PW = 520, PH = 780, PX = (W - PW) / 2, PY = 80;
  await paintPoster(ctx, item, posterUrls, PX, PY, PW, PH, 40);

  // título (hasta 2 líneas)
  ctx.textAlign = "center";
  ctx.fillStyle = "#f4f2ec";
  ctx.font = font(72, 800);
  const words = item.title.split(" ");
  const lines = [""];
  for (const w of words) {
    const probe = (lines[lines.length - 1] + " " + w).trim();
    if (ctx.measureText(probe).width > W - 200 && lines[lines.length - 1]) lines.push(w);
    else lines[lines.length - 1] = probe;
  }
  const shown = lines.slice(0, 2);
  if (lines.length > 2) shown[1] += "…";
  shown.forEach((l, i) => ctx.fillText(l, W / 2, PY + PH + 110 + i * 84));
  let y = PY + PH + 110 + shown.length * 84;

  // estrellas (si la terminaste) o coletilla (progreso / buena pinta)
  if (item.rating && !tagline) {
    ctx.font = "84px system-ui";
    let stars = "";
    for (let i = 1; i <= 5; i++) stars += i <= item.rating ? "★" : "☆";
    ctx.fillStyle = "#f4b43e";
    ctx.fillText(stars, W / 2, y + 30);
    y += 110;
  } else if (tagline) {
    ctx.fillStyle = "#f4b43e";
    ctx.font = font(56, 800);
    ctx.fillText(tagline, W / 2, y + 26);
    y += 100;
  }

  // subtítulo (con la nota de la crítica si la tenemos)
  ctx.fillStyle = "#97a3bd";
  ctx.font = font(40, 600);
  const times = item.rewatches ? ` · vista ${item.rewatches + 1} veces` : "";
  const critic = item.tmdbRating ? ` · ★ ${item.tmdbRating} TMDB` : "";
  ctx.fillText(`${item.year} · ${item.type === "movie" ? "película" : "serie"}${times}${critic}`, W / 2, y + 26);

  // pie de marca
  ctx.fillStyle = "#f4b43e";
  ctx.font = font(44, 800);
  ctx.fillText("🍿 BUTACA", W / 2, H - 80);

  const blob = await new Promise((res) => c.toBlob(res, "image/png"));
  const slug = item.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  // shareBlob decide la vía: nativa en la app, Web Share en móvil, descarga si no hay.
  return shareBlob(blob, `butaca-${slug}.png`, shareTitle || `He visto ${item.title}`);
}

/** Imagen de «Tu año en Butaca»: peli y serie del año y cuatro cifras. */
export async function shareRecap(recap, movie, series, urlsOf) {
  const W = 1080, H = 1350;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#0b0e16";
  ctx.fillRect(0, 0, W, H);
  // luz de proyector desde arriba
  const glow = ctx.createRadialGradient(W / 2, -120, 60, W / 2, -120, 900);
  glow.addColorStop(0, "rgba(244,180,62,0.30)");
  glow.addColorStop(1, "rgba(244,180,62,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  const text = (t, x, y, px, color, weight = 800, max = W - 120) => {
    ctx.textAlign = "center";
    ctx.fillStyle = color;
    // si no cabe, primero encoge (hasta un 30 %) y solo después recorta con «…»
    let size = px;
    do { ctx.font = font(size, weight); size -= 2; } while (ctx.measureText(t).width > max && size > px * 0.7);
    let s = t;
    while (s.length > 1 && ctx.measureText(s).width > max) s = `${s.replace(/…$/, "").slice(0, -1).trimEnd()}…`;
    ctx.fillText(s, x, y);
  };

  text(`Mi ${recap.year} en Butaca`, W / 2, 130, 84, "#f4f2ec");

  // peli y serie del año, lado a lado (o la que haya, centrada)
  const stars = [movie && { item: movie, label: "PELI DEL AÑO" }, series && { item: series, label: "SERIE DEL AÑO" }].filter(Boolean);
  const PW = 400, PH = 600, PY = 260, GAP = 80;
  const left = (W - (PW * stars.length + GAP * (stars.length - 1))) / 2;
  for (const [i, { item, label }] of stars.entries()) {
    const x = left + i * (PW + GAP);
    text(label, x + PW / 2, PY - 30, 34, "#f4b43e", 800, PW);
    await paintPoster(ctx, item, urlsOf(item), x, PY, PW, PH, 32);
    text(item.title, x + PW / 2, PY + PH + 62, 42, "#f4f2ec", 800, PW + 40);
    if (item.rating) text("★".repeat(item.rating) + "☆".repeat(5 - item.rating), x + PW / 2, PY + PH + 116, 40, "#f4b43e", 700, PW);
  }

  const cells = [
    [recap.movies.length, recap.movies.length === 1 ? "peli" : "pelis"],
    recap.hours && [recap.hours, recap.hours === 1 ? "hora de cine" : "horas de cine"],
    recap.series.length && [recap.series.length, recap.series.length === 1 ? "serie acabada" : "series acabadas"],
    recap.streak > 1 && [recap.streak, "días seguidos"],
  ].filter((x) => x && x[0]);
  const y = stars.length ? 1100 : 640;
  cells.forEach(([n, label], i) => {
    const x = (W / cells.length) * (i + 0.5);
    text(String(n), x, y, 92, "#f4f2ec", 800, W / cells.length);
    text(label, x, y + 48, 30, "#97a3bd", 600, W / cells.length - 20);
  });

  text("🍿 BUTACA", W / 2, H - 92, 44, "#f4b43e");
  text("gratis en Google Play", W / 2, H - 46, 28, "#97a3bd", 600);

  const blob = await new Promise((res) => c.toBlob(res, "image/png"));
  return shareBlob(blob, `butaca-mi-${recap.year}.png`, `Mi ${recap.year} en Butaca`);
}
