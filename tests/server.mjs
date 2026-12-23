// Sirve dist/index.html por http://localhost, como en el móvil (allí la app también es
// una web en localhost). Abrirla como file:// hacía fallar tests al azar: si un
// addInitScript toca localStorage, Chromium pierde lo guardado al recargar ~1 de cada
// 5 veces (36 de 180 con file://, 0 de 180 con http, medido el 2026-12-23).
// Sin sw.js: el service worker solo se prueba en smoke3 y smoke24, con su servidor.
import http from "node:http";
import { readFileSync } from "node:fs";

const html = readFileSync("dist/index.html");
const server = http.createServer((req, res) => {
  const page = req.url.split("?")[0] === "/index.html";
  res.writeHead(page ? 200 : 404, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(page ? html : "");
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
server.unref(); // que no impida terminar al test
export const PAGE = `http://localhost:${server.address().port}/index.html`;
