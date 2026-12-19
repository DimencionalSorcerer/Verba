import { JSDOM, ResourceLoader } from "jsdom";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

class Loader extends ResourceLoader {
  constructor(opts) { super(); this.opts = opts || {}; this.requested = []; }
  fetch(url) {
    const path = new URL(url).pathname.replace(/^\//, "");
    this.requested.push(path);
    if (/fonts\.g/.test(url)) return Promise.resolve(Buffer.from(""));
    if (this.opts.offline && path.startsWith("vendor/")) return Promise.reject(new Error("offline"));
    const file = resolve(ROOT, path);
    return existsSync(file) ? Promise.resolve(readFileSync(file)) : Promise.reject(new Error("404 " + path));
  }
}

/* Crea la app completa en jsdom. opts: { seed:{clave:valor}, offline, skew } */
export async function boot(opts = {}) {
  const html = readFileSync(resolve(ROOT, "index.html"), "utf8").replace(/<link[^>]+(googleapis|gstatic)[^>]*>/g, "");
  const loader = new Loader(opts);
  const dom = new JSDOM(html, {
    url: "http://localhost/", runScripts: "dangerously", resources: loader, pretendToBeVisual: true,
    beforeParse(w) {
      const Real = w.Date;
      w.__skew = opts.skew || 0;
      w.Date = class extends Real {
        constructor(...a) { if (a.length) super(...a); else super(Real.now() + w.__skew); }
        static now() { return Real.now() + w.__skew; }
      };
      if (opts.seed) Object.keys(opts.seed).forEach((k) => w.localStorage.setItem(k, typeof opts.seed[k] === "string" ? opts.seed[k] : JSON.stringify(opts.seed[k])));
      if (opts.failWrite) {
        const real = w.Storage.prototype.setItem;
        w.Storage.prototype.setItem = function (k, v) { if (k === opts.failWrite) { const e = new w.Error("fallo simulado"); e.name = "QuotaExceededError"; throw e; } return real.call(this, k, v); };
      }
      w.Range.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, bottom: 0, right: 0 });
      w.Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} });
      w.document.elementFromPoint = () => null;
      w.HTMLElement.prototype.scrollIntoView = () => {};
      w.scrollTo = () => {};
      if (!w.matchMedia) w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
      if (!w.document.fonts) w.document.fonts = { load: () => Promise.resolve() };
    }
  });
  const w = dom.window;
  await new Promise((ok) => (w.document.readyState === "complete" ? ok() : w.addEventListener("load", ok)));
  await sleep(30);
  return { w, dom, loader, $: (s, r) => (r || w.document).querySelector(s), $$: (s, r) => Array.from((r || w.document).querySelectorAll(s)) };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(fn, ms = 3000) {
  const t = Date.now();
  while (Date.now() - t < ms) { const v = fn(); if (v) return v; await sleep(15); }
  throw new Error("timeout esperando condición: " + fn.toString().slice(0, 80));
}
export const MIN = 60000, DAY = 86400000;
export function click(w, el) { el.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true })); }
export function submit(w, form) { form.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true })); }
export const ls = (w, k) => JSON.parse(w.localStorage.getItem(k) || "null");
