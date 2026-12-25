// Todas las pruebas a la vez: `npm test` (o `node tests/run.mjs 28 35` para algunas).
//
// Por qué no basta el código de salida: las más antiguas solo ESCRIBEN el fallo («✗ FALLO»
// o «algo: false») y terminan bien. Contarlas por el código dio por buena smoke2 durante
// meses con una comprobación rota. Aquí falla la que devuelva error o lo escriba.
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";

const only = process.argv.slice(2);
const files = readdirSync("tests").filter((f) => /^smoke\d*\.mjs$/.test(f))
  .filter((f) => !only.length || only.includes(/\d+/.exec(f)?.[0] || "1"));
const BAD = /FALLO|: false\b|^\s*(\w*Error|Uncaught)\b/;
const pending = [...files];
const failed = [];
let checks = 0;

const run = (f) => new Promise((resolve) => {
  let out = "";
  const p = spawn("node", [`tests/${f}`]);
  const t = setTimeout(() => { out += "\nFALLO: más de 120 s"; p.kill(); }, 120e3);
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (out += d));
  p.on("close", (code) => {
    clearTimeout(t);
    const lines = out.split("\n");
    checks += lines.filter((l) => /^✓|: true\b/.test(l)).length;
    const bad = lines.filter((l) => BAD.test(l));
    if (code || bad.length) failed.push({ f, code, lines: bad.length ? bad : lines.slice(-8) });
    resolve();
  });
});
await Promise.all(Array.from({ length: 8 }, async () => { while (pending.length) await run(pending.shift()); }));
for (const x of failed) console.log(`✗ ${x.f} (código ${x.code})\n  ${x.lines.slice(0, 12).join("\n  ")}`);
console.log(`${files.length - failed.length} de ${files.length} pruebas en verde · ${checks} comprobaciones`);
process.exit(failed.length ? 1 : 0);
