// Compila src/engine.js → ../../vendor/verba-editor.js (un solo archivo, sin dependencias en tiempo de ejecución).
// Uso:  npm ci && npm run build
import { build } from "esbuild";
import { readFileSync, writeFileSync, statSync, mkdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, "../../vendor/verba-editor.js");
mkdirSync(dirname(out), { recursive: true });

const pkg = JSON.parse(readFileSync(resolve(here, "package.json"), "utf8"));
const banner = `/* Verba · vendor/verba-editor.js — generado con tools/editor-build (npm run build). No editar a mano.
   Incluye: Tiptap ${pkg.dependencies["@tiptap/core"]} y ProseMirror (licencia MIT). Ver tools/editor-build/README.md. */`;

await build({
  entryPoints: [resolve(here, "src/engine.js")],
  bundle: true, minify: true, format: "iife", target: ["es2019", "chrome80", "safari13"],
  define: { "process.env.NODE_ENV": '"production"' },
  legalComments: "none", banner: { js: banner }, outfile: out, logLevel: "info"
});
const buf = readFileSync(out);
const meta = { engine: "tiptap", version: pkg.dependencies["@tiptap/core"], bytes: statSync(out).size, gzipBytes: gzipSync(buf, { level: 9 }).length };
writeFileSync(resolve(here, "../../vendor/verba-editor.meta.json"), JSON.stringify(meta, null, 2) + "\n");
console.log(meta);
