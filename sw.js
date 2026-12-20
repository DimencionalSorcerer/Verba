/* Verba · sw.js — caché offline. Sube CACHE cada vez que cambies archivos de CORE_REQUIRED. */
const CACHE = "verba-v27";
const FONT_CACHE = "verba-fonts-v1";
/* Motor del editor (~390 KB, ~125 KB gzip): NO se precachea en la instalación. Se descarga la
   primera vez que alguien abre un editor y desde entonces funciona sin conexión. Vive en su propia
   caché para que subir CACHE (cambios de la app) no lo borre; si recompilas el bundle, sube
   EDITOR_CACHE y el ?v= de editor.js. Sin conexión y sin haberlo usado antes, el editor cae a texto simple. */
const EDITOR_CACHE = "verba-editor-v1";
const EDITOR_PATH = "/vendor/verba-editor.js";
const CORE_REQUIRED = [
  "./",
  "index.html",
  "styles.css",
  "data.js",
  "richtext.js",
  "policy.js",
  "storage.js",
  "editor.js",
  "share.js",
  "views.js",
  "app.js"
];
const CORE_OPTIONAL = [
  "manifest.webmanifest",
  "icon-192.png",
  "icon-512.png"
];
const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];

function isCoreRequired(url) {
  var rel = url.pathname.replace(/^\/+/, "");
  return url.pathname.endsWith("/") || CORE_REQUIRED.indexOf(rel) > -1 || CORE_REQUIRED.some((item) => item !== "./" && url.pathname.endsWith("/" + item));
}

function offlineResponse(cache, req) {
  if (req.mode === "navigate") {
    return cache.match("index.html", { ignoreSearch: true })
      .then((idx) => idx || cache.match("./", { ignoreSearch: true }))
      .then((res) => res || new Response("Verba no está disponible sin conexión en este momento.", {
        status: 503,
        statusText: "Service Unavailable",
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      }));
  }
  return Promise.resolve(new Response("", { status: 504, statusText: "Offline" }));
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(CORE_REQUIRED.map((url) => new Request(url, { cache: "reload" })))
        .then(() => Promise.allSettled(
          CORE_OPTIONAL.map((url) =>
            fetch(new Request(url, { cache: "reload" }))
              .then((res) => (res && res.ok ? cache.put(url, res) : null))
              .catch(() => null)
          )
        ))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith("verba-") && k !== CACHE && k !== FONT_CACHE && k !== EDITOR_CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const isFont = FONT_HOSTS.includes(url.hostname);
  if (!sameOrigin && !isFont) return;

  if (sameOrigin && url.pathname.endsWith(EDITOR_PATH)) {
    /* Caché primero (el contenido va versionado por el nombre de la caché); si no está, red y se guarda. */
    event.respondWith(
      caches.open(EDITOR_CACHE).then((cache) =>
        cache.match(req, { ignoreSearch: true }).then((cached) =>
          cached || fetch(req).then((res) => {
            if (res && res.ok && res.type === "basic") cache.put(req, res.clone());
            return res;
          }).catch(() => new Response("", { status: 504, statusText: "Offline" }))
        )
      )
    );
    return;
  }

  if (sameOrigin && (req.mode === "navigate" || isCoreRequired(url))) {
    /* Archivos esenciales: red primero para no atrapar versiones antiguas; si falla, caché offline. */
    event.respondWith(
      caches.open(CACHE).then((cache) =>
        fetch(req)
          .then((res) => {
            if (res && res.ok && res.type === "basic") cache.put(req, res.clone());
            return res;
          })
          .catch(() =>
            cache.match(req, { ignoreSearch: true })
              .then((cached) => cached || offlineResponse(cache, req))
          )
      )
    );
    return;
  }

  const cacheName = isFont ? FONT_CACHE : CACHE;
  event.respondWith(
    caches.open(cacheName).then((cache) =>
      cache.match(req, { ignoreSearch: true }).then((cached) => {
        const allowOpaqueFont = isFont && (!req.destination || req.destination === "style" || req.destination === "font");
        const revalidate = fetch(req)
          .then((res) => {
            if (res && (res.ok || (allowOpaqueFont && res.type === "opaque"))) {
              cache.put(req, res.clone());
            }
            return res;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(revalidate);
          return cached;
        }
        return revalidate.then((res) => res || offlineResponse(cache, req));
      })
    )
  );
});
