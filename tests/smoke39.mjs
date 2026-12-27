// Videoclub (27 dic 2026, idea del usuario): las estanterías por género, la caja en la mano
// —abajo pone cuál es, y por detrás se lee—, llevársela, y que con miles de títulos no se
// pongan todas las cajas de golpe.
import { PAGE } from "./server.mjs";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
let fallos = 0;
const ok = (label, cond) => { if (!cond) fallos++; console.log(`${cond ? "✓" : "✗ FALLO"} ${label}`); };
const DIA = 864e5;
const fecha = (d) => new Date(Date.now() + d * DIA).toISOString().slice(0, 10);
const peli = (id, title, genre, mas = {}) => ({
  id, tmdbId: 1000 + id, type: "movie", title, year: 2020, genre, runtime: 110, status: "watchlist", released: "2020-05-05",
  synopsis: `Sinopsis de ${title}.`, addedAt: Date.now() - id * DIA, poster: { from: "#3b4863", to: "#0b0e16", emoji: "🎬" }, ...mas,
});
const VIDEOTECA = [
  ...[1, 2, 3, 4, 5].map((n) => peli(n, `Risas ${n}`, "Comedia · Romance", n < 4 ? { runtime: 88 } : {})),
  ...[6, 7, 8, 9].map((n) => peli(n, `Susto ${n}`, "Terror")),
  peli(10, "Al revés", "Western", { released: fecha(-10) }),
  peli(11, "Sin completar", "Película · TMDB"),
  peli(12, "La del año que viene", "Terror", { released: fecha(90) }),
  peli(13, "Quitada", "Terror", { status: "skipped" }),
  ...[14, 15].map((n) => peli(n, `Vista ${n}`, "Drama", { status: "watched", rating: 5, watchedAt: Date.now() - n * DIA })),
  { ...peli(20, "Serie corta", "Drama"), type: "series", runtime: undefined, seasons: [{ eps: 6, watched: 0 }] },
];

async function abrir(lib, opt = {}) {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 873 }, hasTouch: true, ...opt });
  await ctx.route(/api\.themoviedb\.org/, (r) => r.fulfill({
    json: { results: [], overview: "", genres: [], runtime: 100, credits: { cast: [{ id: 1, name: "Ana Ruiz" }], crew: [{ id: 2, job: "Director", name: "Eva Sanz" }] }, "watch/providers": { results: { ES: { flatrate: [{ provider_name: "Filmin" }] } } } },
  }));
  await ctx.route(/(tvmaze|itunes\.apple|image\.tmdb)/, (r) => r.abort());
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.addInitScript((l) => {
    const set = (k, v) => localStorage.getItem(`butaca:${k}`) ?? localStorage.setItem(`butaca:${k}`, v);
    set("welcome:v1", "1"); set("tour:v1", "1"); set("tmdb-key", "k"); set("lib:v1", l);
  }, JSON.stringify(lib));
  await page.goto(PAGE);
  await page.waitForTimeout(500);
  return { ctx, page };
}
const entrar = async (page) => { await page.getByRole("button", { name: "Abrir Videoclub" }).click(); await page.waitForTimeout(500); };
const estante = (page, nombre) => page.getByRole("region", { name: nombre, exact: true });
const cajas = (page, nombre) => estante(page, nombre).locator(".vc-box").evaluateAll((l) => l.map((b) => b.getAttribute("aria-label")));
const nombre = (page) => page.locator(".vc-name p").first().innerText();
const arrastrar = async (page, zona, dx) => {
  const c = await page.locator(zona).boundingBox();
  const x = c.x + c.width / 2, y = c.y + c.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + Math.sign(dx) * 10, y);
  await page.mouse.move(x + dx, y, { steps: 8 });
  await page.waitForTimeout(120); // quieto antes de soltar: sin impulso
  await page.mouse.up(); await page.waitForTimeout(900);
};
const estados = (page) => page.evaluate(() => Object.fromEntries(JSON.parse(localStorage.getItem("butaca:lib:v1")).map((i) => [i.title, i.status])));

{
  const { page } = await abrir(VIDEOTECA);
  await entrar(page);
  const nombres = await page.locator(".vc-shelf").evaluateAll((l) => l.map((s) => s.getAttribute("aria-label")));
  console.log("  estanterías:", nombres.join(" | "));
  ok("1. estanterías por género, con las de siempre delante y las que no han salido al final",
    nombres.join() === "Recién llegadas,Para una noche corta,Comedia,Romance,Terror,Rarezas,Todas, de la A a la Z,Aún no han salido");
  ok("   en Terror, solo las que ya se pueden ver y no has quitado", (await cajas(page, "Terror")).sort().join() === "Susto 6,Susto 7,Susto 8,Susto 9");
  ok("   las sueltas (y las que se añadieron sin género) van a Rarezas", (await cajas(page, "Rarezas")).sort().join() === "Al revés,Sin completar");
  ok("   las cortas, de 95 minutos o menos", (await cajas(page, "Para una noche corta")).length === 3);
  ok("   la que se estrenó hace nada lleva su pegatina", await estante(page, "Rarezas").locator(".vc-box", { hasText: "Al revés" }).locator(".vc-burst").count() === 1);
  const antes = await cajas(page, "Comedia");
  await page.reload(); await page.waitForTimeout(500); await entrar(page);
  ok("   el orden no baila: el mismo día, el mismo", (await cajas(page, "Comedia")).join() === antes.join());
  await page.screenshot({ path: "shot39-tienda.png" });

  const orden = await cajas(page, "Todas, de la A a la Z");
  await estante(page, "Todas, de la A a la Z").locator(".vc-box").nth(1).click();
  await page.waitForTimeout(700);
  ok("2. al coger una, abajo pone cuál es", await nombre(page) === orden[1] && await page.getByText(`2 de ${orden.length}`).isVisible());
  await arrastrar(page, ".vc-stage", -150);
  ok("   al pasar a la siguiente, cambia el nombre", await nombre(page) === orden[2]);
  await arrastrar(page, ".vc-spines", -24 * 4 - 10);
  ok("   por los lomos se va más rápido (cuatro de golpe)", await nombre(page) === orden[6]);
  await arrastrar(page, ".vc-spines", 900);
  ok("   en la punta se para en la primera", await nombre(page) === orden[0]);
  // pasando a tirones, el fondo de detrás no se apaga nunca (lo vio el usuario en su móvil: un parpadeo en negro)
  await page.evaluate(() => {
    window.tapado = [];
    const mira = () => { if (!window.tapado) return; window.tapado.push(Math.max(0, ...[...document.querySelectorAll(".vc-glow canvas")].map((c) => +getComputedStyle(c).opacity))); requestAnimationFrame(mira); };
    mira();
  });
  for (const t of ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowLeft", "ArrowLeft", "ArrowLeft"]) { await page.keyboard.press(t); await page.waitForTimeout(700); }
  const tapado = await page.evaluate(() => { const l = window.tapado; window.tapado = null; return l; });
  ok("   el fondo no parpadea en negro al pasar", tapado.length > 60 && Math.min(...tapado) === 1 && await nombre(page) === orden[0]);
  // y sin gastar memoria de imagen: si el móvil se queda corto, faltan trozos de carátula (también lo vio él)
  const cdp = await page.context().newCDPSession(page);
  let capas = [];
  cdp.on("LayerTree.layerTreeDidChange", (e) => { if (e.layers) capas = e.layers; });
  await cdp.send("DOM.enable"); await cdp.send("LayerTree.enable");
  await page.keyboard.press("ArrowRight"); await page.waitForTimeout(700);
  await page.keyboard.press("ArrowLeft"); await page.waitForTimeout(1100);
  const pantallas = capas.filter((l) => l.drawsContent).reduce((n, l) => n + l.width * l.height, 0) / (393 * 873);
  await cdp.detach();
  ok(`   con la caja en la mano, pocas capas (${pantallas.toFixed(1)} pantallas) y la tienda sin dibujar`,
    pantallas > 1 && pantallas < 13 && await page.locator(".vc-shop").evaluate((e) => getComputedStyle(e).visibility) === "hidden");
  await page.keyboard.press("ArrowRight"); await page.waitForTimeout(500);
  ok("   con teclado, las flechas", await nombre(page) === orden[1]);

  const centro = await page.locator(".vc-stage").boundingBox();
  const tocar = (dx = 0) => page.mouse.click(centro.x + centro.width / 2 + dx, centro.y + centro.height / 2);
  await tocar(); await page.waitForTimeout(1200);
  const dorso = await page.locator(".vc-turn[data-flipped=true] .vc-back").innerText();
  ok("3. al tocarla se da la vuelta: sinopsis, quién la dirige, quién sale y dónde verla",
    dorso.includes(`Sinopsis de ${orden[1]}.`) && /Eva Sanz/.test(dorso) && /Ana Ruiz/.test(dorso) && /Filmin/.test(dorso));
  await page.screenshot({ path: "shot39-dorso.png" });
  await tocar(centro.width / 2 - 14); await page.waitForTimeout(700);
  ok("   tocar la de al lado la trae al centro, de frente", await nombre(page) === orden[2] && await page.locator(".vc-turn[data-flipped=true]").count() === 0);
  await page.getByRole("button", { name: "Que elija el dependiente" }).click();
  await page.waitForTimeout(2200);
  ok("   «Elige tú» se para en otra distinta", await nombre(page) !== orden[2]);

  const mia = await nombre(page);
  await page.getByRole("button", { name: "Darle la vuelta" }).click(); await page.waitForTimeout(900);
  await page.getByRole("button", { name: "Me la llevo" }).click();
  await page.waitForTimeout(900);
  ok("4. «Me la llevo» la pasa a «Viendo» y lo dice", (await estados(page))[mia] === "watching" && await page.getByText(`Te la llevas: «${mia}»`).isVisible());
  ok("   y en la estantería queda la siguiente, de frente", await nombre(page) !== mia && await page.locator(".vc-turn[data-flipped=true]").count() === 0 && await page.getByText(new RegExp(`de ${orden.length - 1}$`)).isVisible());
  await page.getByRole("button", { name: "Ver su ficha" }).click(); await page.waitForTimeout(600);
  ok("   su ficha se abre encima", await page.getByRole("button", { name: "Cerrar ficha" }).isVisible());
  await page.goBack(); await page.waitForTimeout(400);
  ok("5. «atrás» cierra la ficha…", await page.getByRole("button", { name: "Cerrar ficha" }).count() === 0 && await page.locator(".vc-hand").count() === 1);
  await page.goBack(); await page.waitForTimeout(400);
  ok("   …luego suelta la caja…", await page.locator(".vc-hand").count() === 0 && await page.locator(".vc-shop").count() === 1);

  await estante(page, "Aún no han salido").locator(".vc-box").first().click(); await page.waitForTimeout(700);
  ok("   la que no ha salido no te la puedes llevar", await page.locator(".vc-below button[disabled]").count() === 1);
  await page.goBack(); await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Vistas", exact: true }).last().click(); await page.waitForTimeout(400);
  ok("6. en Vistas, tu colección con su nota (y si son pocas, una estantería)", (await cajas(page, "En la estantería")).length === 2 && await page.locator(".vc-price").count() === 2);
  await page.getByRole("button", { name: "Series", exact: true }).last().click(); await page.waitForTimeout(400);
  ok("   vacía, lo cuenta y ofrece añadir", await page.getByText("Esta estantería está vacía").isVisible() && await page.getByRole("button", { name: "Añadir series" }).isVisible());
  await page.goBack(); await page.waitForTimeout(400);
  ok("   …y «atrás» sale del videoclub", await page.locator(".vc").count() === 0);

  await page.getByRole("button", { name: "Series", exact: true }).click(); await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Verlas en el Videoclub" }).click(); await page.waitForTimeout(500);
  ok("7. desde Series se entra directamente a las series", (await cajas(page, "En la estantería")).join() === "Serie corta");
  await page.goBack(); await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Hoy", exact: true }).click(); await page.waitForTimeout(300);
  const y = async (l) => (await l.first().boundingBox());
  const [des, nov, club, noche, barra] = await Promise.all([page.getByRole("button", { name: "Descubrir" }), page.getByRole("button", { name: "Abrir Novedades" }), page.getByRole("button", { name: "Abrir Videoclub" }), page.getByText("Para esta noche", { exact: true }), page.locator("nav")].map(y));
  ok("   en Hoy, Descubrir y Novedades a la par, el Videoclub debajo, y «Para esta noche» sigue a la vista",
    Math.abs(des.y - nov.y) < 1 && nov.x > des.x + des.width && club.y > des.y + des.height && club.width > des.width * 2 && noche.y + 60 < barra.y);
  ok("   sin errores", page.errors.length === 0);
  if (page.errors.length) console.log(page.errors);
}

{ // una videoteca enorme, y con «reducir movimiento»
  const G = ["Comedia · Romance", "Terror", "Drama", "Acción · Aventura", "Animación"];
  const lib = Array.from({ length: 6000 }, (_, i) => peli(i + 1, `Título ${String(i + 1).padStart(4, "0")}`, G[i % 5]));
  const { page } = await abrir(lib, { reducedMotion: "reduce" });
  const t0 = Date.now();
  await entrar(page);
  const n = await page.locator(".vc-box").count();
  console.log(`  ${n} cajas puestas de 6000, en ${Date.now() - t0 - 500} ms`);
  ok("8. con 6.000 títulos solo se ponen unas pocas cajas por estantería", n > 30 && n <= 16 * 10);
  const fila = estante(page, "Terror").locator(".vc-row");
  await fila.evaluate((e) => { e.scrollLeft = e.scrollWidth; }); await page.waitForTimeout(300);
  ok("   y al llegar al final van saliendo más", await fila.locator(".vc-box").count() === 32);
  await page.getByRole("button", { name: "Ver la estantería Todas, de la A a la Z" }).click(); await page.waitForTimeout(400);
  ok("   el rótulo abre la estantería entera por el principio", await nombre(page) === "Título 0001" && await page.getByText("1 de 6000").isVisible());
  ok("   y en la mano solo existen las que se ven", await page.locator(".vc-case").count() <= 9 && await page.locator(".vc-lomo").count() < 40);
  await page.getByRole("button", { name: "Que elija el dependiente" }).click(); await page.waitForTimeout(200);
  ok("   con «reducir movimiento», el dependiente elige sin dar vueltas", await nombre(page) !== "Título 0001");
  ok("   sin errores", page.errors.length === 0);
}

{ // recién instalada: sin nada que enseñar, no estorba
  const { page } = await abrir([]);
  ok("9. sin nada apuntado no sale en Hoy", await page.getByRole("button", { name: "Abrir Videoclub" }).count() === 0);
}

await browser.close();
console.log(fallos ? `\n${fallos} fallos` : "\nVideoclub: todo en orden");
process.exit(fallos ? 1 : 0);
