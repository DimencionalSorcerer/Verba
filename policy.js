/* ==========================================================================
   Verba · policy.js
   Política de edición posterior a la publicación. ÚNICO lugar donde se
   configuran las duraciones y se decide si algo puede editarse.

   Modelo elegido: ventana FIJA desde la primera publicación (alternativa A),
   sin reinicio por edición. Motivos: el plazo es predecible para quien escribe,
   no permite cambiar el sentido de un texto indefinidamente después de que
   otras personas lo leyeron o comentaron, y es trivial de validar en servidor
   (publishedAt + duración > ahora).

   ┌─────────────────────────── LIMITACIÓN IMPORTANTE ───────────────────────────┐
   │ Hoy Verba funciona solo en el dispositivo (localStorage). Esta política es   │
   │ una regla de FUNCIONAMIENTO LOCAL, no una protección: quien controle el      │
   │ dispositivo puede cambiar el reloj, editar localStorage o importar un        │
   │ respaldo. Tampoco existe "autor original" verificable: el id local es una    │
   │ constante. Lo que sí hace es aplicar la regla en la capa de datos            │
   │ (storage.js) y no solo en la interfaz, y dejar el contrato listo para        │
   │ validarlo en servidor (ver SERVER_CONTRACT).                                 │
   └──────────────────────────────────────────────────────────────────────────────┘

   Estados:
     draft   → nunca se publicó: se edita sin límite (borradores privados).
     open    → publicado y dentro del plazo.
     locked  → plazo vencido: solo lectura (se puede eliminar, no editar).

   Escritos antiguos publicados antes del editor ("legacy"): su plazo es único y
   común, fijado una sola vez al migrar (meta.editMigration.until) y no se
   reinicia al cerrar la app, recargar ni despublicar y republicar.
   ========================================================================== */
(function (root) {
  "use strict";

  var V = (root.Verba = root.Verba || {});
  var MIN = 60 * 1000, DAY = 24 * 60 * MIN;

  /* ---- CONFIGURACIÓN (cambiar solo aquí) ---- */
  var WINDOWS = {
    entry: 30 * MIN,      // escritos publicados
    topic: 30 * MIN,      // temas de Tertulia
    comment: 10 * MIN     // comentarios y respuestas
  };
  var LEGACY_GRACE = 7 * DAY;   // transición de escritos publicados antes del editor

  function time(iso) { var t = Date.parse(iso); return isNaN(t) ? null : t; }

  /* kind: "entry" | "topic" | "comment"; meta: state.meta del storage. */
  function status(kind, item, meta, now) {
    now = now == null ? Date.now() : now;
    if (!item || !WINDOWS[kind]) return { state: "locked", until: null, remaining: 0, legacy: false, reason: "unknown" };

    var published, start;
    if (kind === "entry") {
      published = !!item.publishedAt || item.visibility === "public";
      start = time(item.publishedAt);
    } else {
      published = true;                       // temas y comentarios nacen publicados
      start = time(item.createdAt);
    }
    if (!published) return { state: "draft", until: null, remaining: Infinity, legacy: false, reason: "" };

    var until, legacy = false;
    if (kind === "entry" && item.legacy) {
      legacy = true;
      var m = meta && meta.editMigration && time(meta.editMigration.until);
      until = m;                               // sin dato de migración → bloqueado (más seguro)
    } else if (kind === "entry" && start == null) {
      // Publicado pero la migración aún no pudo sellarlo (p. ej. almacenamiento lleno): no se bloquea.
      return { state: "open", until: null, remaining: Infinity, legacy: true, reason: "migration-pending" };
    } else {
      until = start == null ? null : start + WINDOWS[kind];
    }
    if (until == null) return { state: "locked", until: null, remaining: 0, legacy: legacy, reason: "no-date" };
    var remaining = until - now;
    return remaining > 0
      ? { state: "open", until: until, remaining: remaining, legacy: legacy, reason: "" }
      : { state: "locked", until: until, remaining: 0, legacy: legacy, reason: "expired" };
  }

  function formatRemaining(ms) {
    if (ms === Infinity || ms == null) return "";
    if (ms >= DAY) { var d = Math.ceil(ms / DAY); return d + (d === 1 ? " día" : " días"); }
    if (ms >= 60 * MIN) { var h = Math.floor(ms / (60 * MIN)); return h + " h " + Math.floor((ms % (60 * MIN)) / MIN) + " min"; }
    if (ms >= MIN) return Math.ceil(ms / MIN) + " min";
    return Math.max(1, Math.ceil(ms / 1000)) + " s";
  }

  /* Texto corto para insignias y avisos. */
  function label(st) {
    if (st.state === "draft") return "";
    if (st.state === "locked") return "Solo lectura";
    return st.remaining === Infinity ? "Editable" : "Editable · quedan " + formatRemaining(st.remaining);
  }

  function setWindow(kind, ms) {
    if (WINDOWS[kind] && typeof ms === "number" && ms >= 0 && isFinite(ms)) WINDOWS[kind] = ms;
  }

  V.policy = {
    WINDOWS: WINDOWS,
    LEGACY_GRACE: LEGACY_GRACE,
    status: status,
    label: label,
    formatRemaining: formatRemaining,
    setWindow: setWindow,

    /* Contrato para el futuro servidor (Supabase). Esta política es la que el
       backend debe imponer; el cliente solo la refleja. */
    SERVER_CONTRACT: {
      note: "Validar en servidor con la hora del servidor y la identidad autenticada.",
      rule: "UPDATE permitido solo si auth.uid() = author_id AND now() <= published_at + window(kind) (o legacy_until).",
      immutable: ["author_id", "published_at", "created_at", "kind", "visibility→publicación inicial"],
      suggestion: "Trigger BEFORE UPDATE + política RLS; guardar edited_at y, opcionalmente, historial de versiones."
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
