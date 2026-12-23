// «Tu año en Butaca»: los números del resumen anual. Solo cálculo; la pantalla está en
// App.jsx (YearRecap) y la imagen para compartir en share.js (shareRecap).
//
// Regla: solo lo que se puede demostrar. Cuenta lo visto ESE año (`seenAt`), nunca lo
// «de antes». No hay cifra de capítulos: hasta la 1.11, decir «voy por el T3·E5» al
// añadir una serie sumaba todos los anteriores ese día, y el total saldría inflado.

/** Cuándo la viste (ms), o 0 si ya la habías visto antes de apuntarla (`past`) o no hay
    fecha. Es la única forma buena de saberlo: no usar `watchedAt` a pelo. */
export const seenAt = (i) => (i.past ? 0 : i.watchedAt || 0);

/** El año del que toca hablar: en enero, todavía el anterior. */
export function recapYear(now = new Date()) {
  return now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
}

/** ¿Es época de resumen? Del 20 de diciembre al 15 de enero. */
export function recapSeason(now = new Date()) {
  const m = now.getMonth(), d = now.getDate();
  return (m === 11 && d >= 20) || (m === 0 && d <= 15);
}

// géneros de relleno de los resultados de TMDB sin hidratar: «Película · TMDB»
const NOT_GENRE = /^(tmdb|película|serie)$/i;

/** Días seguidos: la racha más larga entre fechas "2026-12-23" ordenadas. */
function longestRun(days) {
  let best = 0, run = 0, prev = null;
  for (const k of days) {
    const [y, m, d] = k.split("-").map(Number);
    const n = Math.round(Date.UTC(y, m - 1, d) / 864e5); // en UTC: sin saltos por cambio de hora
    run = prev !== null && n === prev + 1 ? run + 1 : 1;
    prev = n;
    best = Math.max(best, run);
  }
  return best;
}

export function buildRecap(lib, activity, year) {
  const inYear = lib
    .filter((i) => seenAt(i) && new Date(seenAt(i)).getFullYear() === year)
    // una serie terminada puede estar otra vez en marcha (temporada nueva, revisionado);
    // lo devuelto a «Por ver» o abandonado no se presume
    .filter((i) => i.status === "watched" || i.rewatching || (i.type === "series" && ["watching", "paused"].includes(i.status)))
    .sort((a, b) => seenAt(b) - seenAt(a));
  const movies = inYear.filter((i) => i.type === "movie");
  const series = inYear.filter((i) => i.type === "series");
  const byBest = (a, b) => (b.rating || 0) - (a.rating || 0) || (b.rewatches || 0) - (a.rewatches || 0) || seenAt(b) - seenAt(a);

  const genres = {};
  for (const i of inYear) {
    for (const g of (i.genre || "").split("·").map((x) => x.trim())) if (g && !NOT_GENRE.test(g)) genres[g] = (genres[g] || 0) + 1;
  }

  const months = Array(12).fill(0);
  for (const i of inYear) months[new Date(seenAt(i)).getMonth()]++;
  const top = Math.max(...months);

  const days = Object.keys(activity).filter((k) => k.startsWith(`${year}-`)).sort();
  const rated = inYear.filter((i) => i.rating);
  const start = Math.min(...lib.map((i) => i.addedAt || Infinity), ...days.slice(0, 1).map((k) => new Date(`${k}T12:00`).getTime()));

  return {
    year,
    total: inYear.length,
    movies, series,
    bestMovies: [...movies].sort(byBest),
    bestSeries: [...series].sort(byBest),
    hours: Math.round(movies.reduce((n, i) => n + (i.runtime || 110), 0) / 60),
    average: rated.length ? (rated.reduce((n, i) => n + i.rating, 0) / rated.length).toFixed(1).replace(".", ",") : null,
    worst: [...rated].filter((i) => i.rating <= 2).sort((a, b) => a.rating - b.rating || seenAt(b) - seenAt(a))[0] || null,
    genres: Object.entries(genres).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es")).slice(0, 4),
    days: days.length,
    streak: longestRun(days),
    month: top >= 2 ? { index: months.indexOf(top), n: top } : null,
    // si empezaste con Butaca a mitad de año, el resumen lo dice en vez de disimularlo
    since: Number.isFinite(start) && start > new Date(year, 0, 31).getTime() && new Date(start).getFullYear() === year ? start : null,
  };
}
