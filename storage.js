/* ==========================================================================
   Verba · storage.js
   Capa de persistencia sobre localStorage. Expone window.Verba.storage.

   - Solo guarda lo que crea la persona (escritos, comentarios, temas,
     guardados). El catálogo y el mock viven en data.js y nunca se persisten.
   - Todo lo que entra (de localStorage o de un respaldo) pasa por un
     sanitizador: lo inválido se descarta y los textos se recortan.
   - Si localStorage falla (lleno, bloqueado), la app sigue funcionando en
     memoria y se avisa con el callback de onError().
   - Para migrar a un backend, basta reimplementar estas mismas funciones.
   Requiere data.js, richtext.js y policy.js cargados antes.

   Editor (v3 del esquema): los escritos, comentarios y temas pueden llevar un
   documento enriquecido (doc / promptDoc) ADEMÁS del texto plano. El texto
   plano (text / prompt) sigue siendo la fuente que leen Hoy, buscar, copiar y
   compartir imagen: cuando hay documento, se recalcula siempre desde él.
   Guardar un cambio de contenido es atómico: el valor anterior no se reemplaza
   hasta confirmar que el nuevo quedó escrito (ver commit()).
   ========================================================================== */
(function (root) {
  "use strict";

  var V = (root.Verba = root.Verba || {});

  var KEYS = {
    entries: "verba.v2.entries",
    comments: "verba.v2.comments",
    topics: "verba.v2.topics",
    saved: "verba.v2.saved",
    liked: "verba.v2.liked",
    meta: "verba.v2.meta",
    drafts: "verba.v2.drafts"          // v3: borradores del editor (no forma parte del respaldo)
  };
  var LEGACY_KEYS = { mine: "mine", favorites: "fav2" };   // versión 1 de Verba

  var LIMITS = {
    text: 0, title: 120, name: 80, source: 120,
    tag: 24, tags: 8, pick: 3, comment: 1000, topicTitle: 140, topicPrompt: 500, id: 80,
    bio: 160, handle: 20, draftSlots: 30
  };

  var D = null;                       // Verba.data (se asigna en init)
  var RT = null, P = null;            // Verba.richtext y Verba.policy
  var LOCAL = "u-local";
  var reserved = new Set();           // ids de catálogo/mock: un respaldo no puede pisarlos
  var errorHandler = function () {};
  var state = { entries: [], comments: [], topics: [], saved: [], liked: [], meta: {}, drafts: {} };
  var lastErr = null;                 // último error de edición ({code, message})

  /* ---------- localStorage seguro ---------- */

  function read(key, fallback) {
    try {
      var raw = root.localStorage.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function write(key, value) {
    try {
      root.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      errorHandler(e);
      return false;
    }
  }

  function persist(name) { return write(KEYS[name], state[name]); }

  /* ---------- Validación ---------- */

  function has(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function str(v, max) {
  if (typeof v !== "string") return "";
  var value = v.trim();
  return max > 0 ? value.slice(0, max) : value;
}
  function isoOr(v, fallback) {
    return typeof v === "string" && !isNaN(Date.parse(v)) ? v : (fallback || new Date().toISOString());
  }

  function isoOrEmpty(v) {
    return typeof v === "string" && !isNaN(Date.parse(v)) ? v : "";
  }

  function cleanTags(v) {
    var list = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
    var out = [];
    list.forEach(function (t) {
      t = str(String(t), 64).replace(/^#/, "").toLowerCase().slice(0, LIMITS.tag);
      if (t && out.indexOf(t) === -1) out.push(t);
    });
    return out.slice(0, LIMITS.tags);
  }

  /* Claves de clasificación: solo valen las del catálogo de data.js; lo demás se descarta. */
  function validKey(pairs, k) {
    for (var i = 0; i < pairs.length; i++) if (pairs[i][0] === k) return true;
    return false;
  }
  function cleanKeys(list, pairs, max) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (k) {
      k = typeof k === "string" ? k : "";
      if (validKey(pairs, k) && out.indexOf(k) === -1) out.push(k);
    });
    return out.slice(0, max);
  }
  function count(v) { return Math.max(0, parseInt(v, 10) || 0); }

  function sanitizeEntry(r) {
    if (!r || typeof r !== "object" || r.isMock === true) return null;
    var id = str(r.id, LIMITS.id);
    var rich = r.doc ? RT.sanitize(r.doc, "escritos", LIMITS.text) : null;
    var text = rich ? rich.text : str(r.text, LIMITS.text);     // con documento, el texto plano se deriva de él
    if (!id || reserved.has(id) || !text || !has(D.KINDS, r.kind)) return null;

    var visibility = r.visibility === "public" ? "public" : "private";
    var candidate = !!r.dailyCandidate;
    var status = D.DAILY_STATUS.indexOf(r.dailyStatus) > -1 ? r.dailyStatus : "none";
    if (status !== "none" && !(candidate && visibility === "public")) status = "none";   // invariante del esquema

    return {
      id: id,
      kind: r.kind,
      title: str(r.title, LIMITS.title),
      text: text,
      authorName: str(r.authorName, LIMITS.name) || "Tú",
      source: str(r.source, LIMITS.source),
      publishedBy: str(r.publishedBy, LIMITS.id) || LOCAL,
      createdAt: isoOr(r.createdAt),
      visibility: visibility,
      dailyCandidate: candidate,
      dailyStatus: status,
      savedCount: Math.max(0, parseInt(r.savedCount, 10) || 0),
      tags: cleanTags(r.tags),
      type: validKey(D.WRITING_TYPES, r.type) ? r.type : "",      // v2: vacío = se deriva de kind
      genres: cleanKeys(r.genres, D.GENRES, LIMITS.pick),
      themes: cleanKeys(r.themes, D.LIT_THEMES, LIMITS.pick),
      likeCount: count(r.likeCount),
      doc: rich ? rich.doc : null,                               // v3: contenido enriquecido (null = solo texto)
      publishedAt: isoOrEmpty(r.publishedAt),                    // v3: primera publicación; se fija una vez
      editedAt: isoOrEmpty(r.editedAt),
      legacy: r.legacy === true                                   // v3: publicado antes del editor (plazo de transición)
    };
  }

  function sanitizeComment(r) {
    if (!r || typeof r !== "object" || r.isMock === true) return null;
    var id = str(r.id, LIMITS.id), targetId = str(r.targetId, LIMITS.id);
    var rich = r.doc ? RT.sanitize(r.doc, "tertulia", LIMITS.comment) : null;
    var text = rich ? rich.text : str(r.text, LIMITS.comment);
    if (!id || reserved.has(id) || !targetId || !text) return null;
    if (r.targetType !== "entry" && r.targetType !== "topic") return null;
    return {
      id: id,
      targetType: r.targetType,
      targetId: targetId,
      parentId: str(r.parentId, LIMITS.id) || null,
      authorName: str(r.authorName, LIMITS.name) || "Tú",
      publishedBy: str(r.publishedBy, LIMITS.id) || LOCAL,
      text: text,
      doc: rich ? rich.doc : null,
      editedAt: isoOrEmpty(r.editedAt),
      createdAt: isoOr(r.createdAt)
    };
  }

  function sanitizeTopic(r) {
    if (!r || typeof r !== "object" || r.isMock === true) return null;
    var id = str(r.id, LIMITS.id), title = str(r.title, LIMITS.topicTitle);
    if (!id || reserved.has(id) || !title) return null;
    var rich = r.promptDoc ? RT.sanitize(r.promptDoc, "tertulia", LIMITS.topicPrompt) : null;
    return {
      id: id,
      title: title,
      prompt: rich ? rich.text : str(r.prompt, LIMITS.topicPrompt),
      promptDoc: rich ? rich.doc : null,
      editedAt: isoOrEmpty(r.editedAt),
      authorName: str(r.authorName, LIMITS.name) || "Tú",
      publishedBy: str(r.publishedBy, LIMITS.id) || LOCAL,
      createdAt: isoOr(r.createdAt),
      visibility: r.visibility === "private" ? "private" : "public",
      status: r.status === "closed" ? "closed" : "open",
      entryIds: (Array.isArray(r.entryIds) ? r.entryIds : []).map(function (x) { return str(x, LIMITS.id); }).filter(Boolean),
      tags: cleanTags(r.tags),
      type: validKey(D.CONV_TYPES, r.type) ? r.type : "",         // v2
      theme: validKey(D.CONV_THEMES, r.theme) ? r.theme : "",
      resolved: r.resolved === true
    };
  }

  function sanitizeIds(v) {
    var out = [];
    (Array.isArray(v) ? v : []).forEach(function (x) {
      x = str(x, LIMITS.id);
      if (x && out.indexOf(x) === -1) out.push(x);
    });
    return out;
  }
    /* ---------- Perfil, preferencias y privacidad (viven en state.meta) ---------- */

  var FONT_SIZES = ["compact", "standard", "wide"];
  var THEME_IDS = ["dark", "oled", "sepia", "amber", "forest", "ink"];
  var HANDLE_MIN = 3;

  function normalizeHandle(v) {
    return String(v == null ? "" : v).normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, LIMITS.handle);
  }
  function cleanBio(v) { return str(v, LIMITS.bio * 2).replace(/\s*\n+\s*/g, " ").slice(0, LIMITS.bio); }
    function cleanPrefs(p) {
    p = p && typeof p === "object" ? p : {};
    var f = parseInt(p.dailyFreq, 10);
    return {
      fontSize: FONT_SIZES.indexOf(p.fontSize) > -1 ? p.fontSize : "standard",
      defaultVisibility: p.defaultVisibility === "public" ? "public" : "private",
      dailyFreq: f === 2 || f === 3 ? f : 1
    };
  }
  function cleanPrivacy(p) {
    p = p && typeof p === "object" ? p : {};
    return { allowComments: p.allowComments !== false, dailyEligible: p.dailyEligible !== false };
  }
  function cleanBlocked(list) {
    var seen = {}, out = [];
    (Array.isArray(list) ? list : []).forEach(function (b) {
      if (!b || typeof b !== "object") return;
      var id = str(b.id, LIMITS.id);
      if (!id || seen[id]) return;
      seen[id] = true;
      out.push({ id: id, name: str(b.name, LIMITS.name) || "Autor", kind: b.kind === "blocked" ? "blocked" : "muted" });
    });
    return out.slice(0, 200);
  }

  /* Valida una lista completa y descarta duplicados por id. */
  function cleanList(list, fn) {
    var seen = {}, out = [];
    (Array.isArray(list) ? list : []).forEach(function (raw) {
      var item = fn(raw);
      if (item && !seen[item.id]) { seen[item.id] = true; out.push(item); }
    });
    return out;
  }

  /* ---------- Utilidades ---------- */

  function newId(prefix) {
    return prefix + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function indexOfId(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return i;
    return -1;
  }

  /* Reglas de merge (importación): el respaldo gana si el id ya existe. */
  function mergeList(targetList, incoming, fn, hooks) {
    var count = 0;
    hooks = hooks || {};
    cleanList(incoming, fn).forEach(function (item) {
      if (reserved.has(item.id)) return;
      item.publishedBy = LOCAL;                  // un respaldo solo trae lo que es de esta persona
      var i = indexOfId(targetList, item.id);
      if (i > -1) {
        // Una importación no puede reescribir contenido cuyo plazo de edición ya venció.
        if (hooks.canReplace && !hooks.canReplace(targetList[i], item)) { if (hooks.onSkip) hooks.onSkip(); return; }
        if (hooks.keepMeta) hooks.keepMeta(targetList[i], item);
        targetList[i] = item;
      } else {
        if (hooks.adopt) hooks.adopt(item);
        targetList.push(item);
      }
      count++;
    });
    return count;
  }

  /* ---------- Escritura confirmada (editor) ---------- */

  function isQuota(err) {
    return err && (err.name === "QuotaExceededError" || err.name === "NS_ERROR_DOM_QUOTA_REACHED" || err.code === 22 || err.code === 1014);
  }

  function fail(code, message) { lastErr = { code: code, message: message }; return null; }

  /* Escribe la lista nueva y la verifica leyéndola de vuelta. El estado en memoria
     solo cambia si la escritura quedó confirmada; si no, se restaura el valor
     anterior y el contenido previo queda intacto. */
  function commit(name, next) {
    var key = KEYS[name], raw = JSON.stringify(next), prev = null, readPrev = false;
    try {
      prev = root.localStorage.getItem(key);
      readPrev = true;
      root.localStorage.setItem(key, raw);
      if (root.localStorage.getItem(key) !== raw) throw new Error("verify");
      state[name] = next;
      return true;
    } catch (e) {
      if (readPrev) {
        try { if (prev == null) root.localStorage.removeItem(key); else root.localStorage.setItem(key, prev); } catch (e2) { /* mejor esfuerzo */ }
      }
      lastErr = { code: "storage", message: isQuota(e) ? "No hay espacio suficiente en este dispositivo para guardar." : "No se pudo guardar en este dispositivo." };
      return false;
    }
  }

  /* Firma del contenido editable: sirve para saber si de verdad cambió. */
  function docSig(x, docKey) { return JSON.stringify(x[docKey] || RT.textToDoc(x.text != null ? x.text : x.prompt)); }
  function contentSig(kind, x) {
    if (kind === "entry") return (x.title || "") + "|" + docSig(x, "doc");
    if (kind === "topic") return (x.title || "") + "|" + (x.prompt || "") + "|" + JSON.stringify(x.promptDoc || null);
    return docSig(x, "doc");
  }

  /* ---------- Migración del editor (v3): fija el plazo de los escritos antiguos ---------- */

  function rawGet(key) { try { return root.localStorage.getItem(key); } catch (e) { return null; } }
  function rawSet(key, v) { if (v == null) root.localStorage.removeItem(key); else root.localStorage.setItem(key, v); }

  /* Los escritos públicos anteriores al editor reciben publishedAt = createdAt y la marca
     legacy, y se fija UNA sola vez meta.editMigration.until (ahora + 7 días). Es aditivo:
     no cambia ningún otro campo. Si algo falla, se restauran los valores originales. */
  function migrateEditing() {
    var m = state.meta;
    var hasMeta = !!(m.editMigration && typeof m.editMigration.until === "string" && !isNaN(Date.parse(m.editMigration.until)));
    var changed = false;
    var list = state.entries.map(function (e) {
      var c = Object.assign({}, e);
      if (c.visibility === "public" && !c.publishedAt) {
        c.publishedAt = c.createdAt;
        if (!hasMeta) c.legacy = true;
        changed = true;
      }
      return c;
    });
    if (hasMeta && !changed) return;

    var nextMeta = Object.assign({}, m);
    if (!hasMeta) {
      var now = Date.now();
      nextMeta.editMigration = { v: 1, at: new Date(now).toISOString(), until: new Date(now + P.LEGACY_GRACE).toISOString() };
    }
    var prevE = rawGet(KEYS.entries), prevM = rawGet(KEYS.meta), wroteE = false;
    try {
      if (changed) { root.localStorage.setItem(KEYS.entries, JSON.stringify(list)); wroteE = true; }
      root.localStorage.setItem(KEYS.meta, JSON.stringify(nextMeta));
    } catch (err) {
      try { if (wroteE) rawSet(KEYS.entries, prevE); rawSet(KEYS.meta, prevM); } catch (e2) { /* mejor esfuerzo */ }
      return;                                    // datos originales intactos; se reintenta en el próximo inicio
    }
    state.entries = list;
    state.meta = nextMeta;
  }

  /* ---------- Borradores del editor ---------- */

  function cleanDrafts(v) {
    var out = {};
    if (!v || typeof v !== "object" || Array.isArray(v)) return out;
    Object.keys(v).slice(0, LIMITS.draftSlots * 2).forEach(function (slot) {
      var d = v[slot];
      if (!/^[a-z]+:[A-Za-z0-9_\-:.]{1,90}$/.test(slot) || !d || typeof d !== "object") return;
      var rich = d.doc ? RT.sanitize(d.doc, "escritos", LIMITS.text) : null;
      out[slot] = { doc: rich ? rich.doc : null, text: rich ? rich.text : str(d.text, LIMITS.text), title: str(d.title, LIMITS.title), savedAt: isoOr(d.savedAt) };
    });
    return out;
  }

  /* ---------- Migración desde la versión 1 ("mine" y "fav2") ---------- */

  function migrateLegacy() {
    if (state.meta.migrated) return;

    var legacyToNew = {};
    D.CATALOG.forEach(function (e) { if (e.legacyId) legacyToNew[e.legacyId] = e.id; });

    var mine = read(LEGACY_KEYS.mine, []);
    (Array.isArray(mine) ? mine : []).forEach(function (m) {
      if (!m || typeof m !== "object" || typeof m.id !== "string" || !has(D.LEGACY_KIND, m.c)) return;
      var stamp = parseInt(m.id.replace(/\D/g, ""), 10);
      var entry = sanitizeEntry({
        id: "e-" + m.id,
        kind: D.LEGACY_KIND[m.c],
        text: m.t,
        authorName: m.a,
        source: m.s,
        publishedBy: LOCAL,
        createdAt: stamp > 1e12 && stamp < 4e12 ? new Date(stamp).toISOString() : undefined,
        visibility: "private"
      });
      if (entry && indexOfId(state.entries, entry.id) === -1) {
        state.entries.push(entry);
        legacyToNew[m.id] = entry.id;
      }
    });

    var fav = read(LEGACY_KEYS.favorites, []);
    (Array.isArray(fav) ? fav : []).forEach(function (old) {
      var id = legacyToNew[old];
      if (id && state.saved.indexOf(id) === -1) state.saved.push(id);
    });

    state.meta.migrated = true;
    persist("entries"); persist("saved"); persist("meta");
    // Las claves antiguas se dejan intactas a propósito (migración no destructiva).
  }

  /* ---------- API pública ---------- */

  var api = {
    LIMITS: LIMITS,

    /** Carga lo guardado y migra la versión 1 si hace falta. Llamar una vez al inicio. */
    init: function (data) {
      D = data;
      RT = root.Verba.richtext;
      P = root.Verba.policy;
      LOCAL = D.LOCAL_USER_ID;
      [D.CATALOG, D.MOCK.entries, D.MOCK.topics, D.MOCK.comments].forEach(function (list) {
        list.forEach(function (x) { reserved.add(x.id); });
      });
      state.entries = cleanList(read(KEYS.entries, []), sanitizeEntry);
      state.comments = cleanList(read(KEYS.comments, []), sanitizeComment);
      state.topics = cleanList(read(KEYS.topics, []), sanitizeTopic);
      state.saved = sanitizeIds(read(KEYS.saved, []));
      state.liked = sanitizeIds(read(KEYS.liked, []));
      var meta = read(KEYS.meta, {});
      state.meta = meta && typeof meta === "object" && !Array.isArray(meta) ? meta : {};
      state.drafts = cleanDrafts(read(KEYS.drafts, {}));
      migrateLegacy();
      migrateEditing();
    },

    /** Registra una función que se llama cuando no se puede escribir en el dispositivo. */
    onError: function (fn) { errorHandler = typeof fn === "function" ? fn : function () {}; },

    newId: newId,

    /* Firma por defecto de la persona (para escritos, comentarios y temas). */
    signature: function () { return str(state.meta.signature, LIMITS.name) || "Tú"; },
    setSignature: function (name) {
      state.meta.signature = str(name, LIMITS.name) || "Tú";
      persist("meta");
    },
    location: function () {
      return state.meta.location || "";
    },
    setLocation: function (loc) {
      state.meta.location = str(loc, 80);
      persist("meta");
    },
        /* Perfil público (forma de la futura tabla profiles) */
    profile: function () {
      return {
        signature: api.signature(),
        handle: normalizeHandle(state.meta.handle),
        bio: cleanBio(state.meta.bio),
        location: str(state.meta.location, 80)
      };
    },
    normalizeHandle: normalizeHandle,
    isValidHandle: function (h) { return h === "" || (h.length >= HANDLE_MIN && h === normalizeHandle(h)); },
    /** Devuelve el perfil guardado, o null (sin escribir nada) si el handle no es válido. */
    setProfile: function (f) {
      f = f || {};
      if (has(f, "handle") && !api.isValidHandle(normalizeHandle(f.handle))) return null;
      if (has(f, "signature")) state.meta.signature = str(f.signature, LIMITS.name) || "Tú";
      if (has(f, "handle")) state.meta.handle = normalizeHandle(f.handle);
      if (has(f, "bio")) state.meta.bio = cleanBio(f.bio);
      if (has(f, "location")) state.meta.location = str(f.location, 80);
      persist("meta");
      return api.profile();
    },

    /* Preferencias de lectura y escritura */
    prefs: function () { return cleanPrefs(state.meta.prefs); },
    setPrefs: function (f) { state.meta.prefs = cleanPrefs(Object.assign({}, api.prefs(), f)); persist("meta"); return api.prefs(); },

    /* Privacidad */
    privacy: function () { return cleanPrivacy(state.meta.privacy); },
    setPrivacy: function (f) { state.meta.privacy = cleanPrivacy(Object.assign({}, api.privacy(), f)); persist("meta"); return api.privacy(); },

    /* Autores silenciados / bloqueados (vacío en Etapa 1; la UI aún no ofrece cómo añadir) */
    blocked: function () { return cleanBlocked(state.meta.blocked); },
    block: function (id, name, kind) {
      state.meta.blocked = cleanBlocked(api.blocked().concat([{ id: id, name: name, kind: kind }]));
      persist("meta");
    },
    unblock: function (id) {
      state.meta.blocked = api.blocked().filter(function (b) { return b.id !== id; });
      persist("meta");
    },

    /* Último respaldo exportado */
    markBackup: function () { state.meta.lastBackupAt = new Date().toISOString(); persist("meta"); },
    lastBackup: function () {
      var v = state.meta.lastBackupAt;
      return typeof v === "string" && !isNaN(Date.parse(v)) ? v : "";
    },

    /** Borra escritos, comentarios, temas y guardados. Con {profile:true} también perfil y preferencias.
        Mantiene meta.migrated para que las claves antiguas ("mine", "fav2") no se reimporten. */
    resetLocal: function (opts) {
      state.entries = []; state.comments = []; state.topics = []; state.saved = []; state.liked = []; state.drafts = {};
      ["entries", "comments", "topics", "saved", "liked", "drafts"].forEach(function (n) { persist(n); });
      if (opts && opts.profile) state.meta = {};
      state.meta.migrated = true;
      persist("meta");
    },
    
    /* Tema visual ("dark" | "oled" | "sepia" | "amber" | "forest" | "ink") */
        theme: function () {
      var t = state.meta && state.meta.theme;
      return THEME_IDS.indexOf(t) > -1 ? t : "dark";
    },
    setTheme: function (theme) {
      var next = THEME_IDS.indexOf(theme) > -1 ? theme : "dark";
      state.meta.theme = next;
      persist("meta");
      return next;
    },

    /* Escritos */
    entries: function () { return state.entries.slice(); },
    hasEntry: function (id) { return indexOfId(state.entries, id) > -1; },
    addEntry: function (fields) {
      lastErr = null;
      var now = new Date().toISOString();
      var entry = sanitizeEntry(Object.assign({}, fields, {
        id: newId("e"), publishedBy: LOCAL, createdAt: now, savedCount: 0, likeCount: 0,
        publishedAt: "", editedAt: "", legacy: false
      }));
      if (!entry) return fail("invalid", "El texto no es válido o está vacío.");
      if (entry.visibility === "public") entry.publishedAt = now;         // primera publicación
      return commit("entries", state.entries.concat([entry])) ? entry : null;
    },
    /** Edita un escrito propio. Aplica la política de ventanas (policy.js) en la capa de datos.
        Devuelve el escrito o null; el motivo queda en lastError(). */
    updateEntry: function (id, fields) {
      lastErr = null;
      var i = indexOfId(state.entries, id);
      if (i < 0) return fail("notfound", "No se encontró el escrito.");
      var old = state.entries[i];
      if (old.publishedBy !== LOCAL) return fail("forbidden", "Solo la persona que lo escribió puede editarlo.");
      if (P.status("entry", old, state.meta).state === "locked") {
        return fail("locked", "El plazo de edición de este escrito terminó. Ahora es de solo lectura.");
      }
      var now = new Date().toISOString();
      var merged = Object.assign({}, old, fields, {
        id: old.id, publishedBy: old.publishedBy, createdAt: old.createdAt, savedCount: old.savedCount,
        likeCount: old.likeCount, legacy: old.legacy, editedAt: old.editedAt
      });
      if (fields && has(fields, "text") && !has(fields, "doc")) merged.doc = null;
      merged.publishedAt = old.publishedAt || (merged.visibility === "public" ? now : "");   // se fija una vez; nunca se reinicia
      var entry = sanitizeEntry(merged);
      if (!entry) return fail("invalid", "El texto no es válido o está vacío.");
      if (contentSig("entry", old) !== contentSig("entry", entry)) entry.editedAt = now;
      var next = state.entries.slice();
      next[i] = entry;
      return commit("entries", next) ? entry : null;
    },
    deleteEntry: function (id) {
      var i = indexOfId(state.entries, id);
      if (i < 0) return false;
      state.entries.splice(i, 1);
      state.comments = state.comments.filter(function (c) { return !(c.targetType === "entry" && c.targetId === id); });
      state.saved = state.saved.filter(function (s) { return s !== id; });
      state.liked = state.liked.filter(function (s) { return s !== id; });
      persist("entries"); persist("comments"); persist("saved"); persist("liked");
      api.clearDraft("entry:" + id);
      return true;
    },

    /* Comentarios (de escritos y de temas de tertulia; un nivel de respuestas) */
    comments: function () { return state.comments.slice(); },
    addComment: function (fields) {
      lastErr = null;
      var c = sanitizeComment(Object.assign({}, fields, {
        id: newId("c"), publishedBy: LOCAL, createdAt: new Date().toISOString(), editedAt: ""
      }));
      if (!c) return fail("invalid", "El comentario no es válido o está vacío.");
      return commit("comments", state.comments.concat([c])) ? c : null;
    },
    /** Edita el texto de un comentario propio dentro de su plazo (policy.js). */
    updateComment: function (id, fields) {
      lastErr = null;
      var i = indexOfId(state.comments, id);
      if (i < 0) return fail("notfound", "No se encontró el comentario.");
      var old = state.comments[i];
      if (old.publishedBy !== LOCAL) return fail("forbidden", "Solo la persona que lo escribió puede editarlo.");
      if (P.status("comment", old, state.meta).state === "locked") return fail("locked", "El plazo de edición de este comentario terminó.");
      var c = sanitizeComment(Object.assign({}, old, { text: fields && fields.text, doc: fields && fields.doc ? fields.doc : null }, {
        id: old.id, targetType: old.targetType, targetId: old.targetId, parentId: old.parentId,
        authorName: old.authorName, publishedBy: old.publishedBy, createdAt: old.createdAt
      }));
      if (!c) return fail("invalid", "El comentario no es válido o está vacío.");
      c.editedAt = contentSig("comment", old) !== contentSig("comment", c) ? new Date().toISOString() : old.editedAt;
      var next = state.comments.slice();
      next[i] = c;
      return commit("comments", next) ? c : null;
    },
    deleteComment: function (id) {
      var before = state.comments.length;
      state.comments = state.comments.filter(function (c) { return c.id !== id && c.parentId !== id; });
      if (state.comments.length === before) return false;
      persist("comments");
      return true;
    },

    /* Temas de tertulia */
    topics: function () { return state.topics.slice(); },
    addTopic: function (fields) {
      lastErr = null;
      var t = sanitizeTopic(Object.assign({}, fields, {
        id: newId("t"), publishedBy: LOCAL, createdAt: new Date().toISOString(), status: "open", editedAt: ""
      }));
      if (!t) return fail("invalid", "El tema no es válido.");
      return commit("topics", state.topics.concat([t])) ? t : null;
    },
    /** Edita título y descripción de un tema propio dentro de su plazo (policy.js). */
    updateTopic: function (id, fields) {
      lastErr = null;
      var i = indexOfId(state.topics, id);
      if (i < 0) return fail("notfound", "No se encontró el tema.");
      var old = state.topics[i];
      if (old.publishedBy !== LOCAL) return fail("forbidden", "Solo la persona que lo abrió puede editarlo.");
      if (P.status("topic", old, state.meta).state === "locked") return fail("locked", "El plazo de edición de este tema terminó.");
      var t = sanitizeTopic(Object.assign({}, old, {
        title: fields && fields.title, prompt: fields && fields.prompt, promptDoc: fields && fields.promptDoc ? fields.promptDoc : null
      }, {
        id: old.id, authorName: old.authorName, publishedBy: old.publishedBy, createdAt: old.createdAt,
        visibility: old.visibility, status: old.status, entryIds: old.entryIds, type: old.type, theme: old.theme,
        tags: old.tags, resolved: old.resolved
      }));
      if (!t) return fail("invalid", "El tema necesita un título.");
      t.editedAt = contentSig("topic", old) !== contentSig("topic", t) ? new Date().toISOString() : old.editedAt;
      var next = state.topics.slice();
      next[i] = t;
      return commit("topics", next) ? t : null;
    },
    /** Solo el autor (temas creados en este dispositivo) marca o desmarca "resuelta". */
    setTopicResolved: function (id, resolved) {
      var i = indexOfId(state.topics, id);
      if (i < 0) return null;
      state.topics[i].resolved = !!resolved;
      persist("topics");
      return state.topics[i];
    },

    /* Guardados: lista de ids, el más reciente al final */
    saved: function () { return state.saved.slice(); },
    isSaved: function (id) { return state.saved.indexOf(id) > -1; },
    toggleSaved: function (id) {
      var i = state.saved.indexOf(id);
      if (i > -1) state.saved.splice(i, 1); else state.saved.push(id);
      persist("saved");
      return i < 0;
    },

    /* Me gusta propios: lista de ids (el contador de otras personas vive en Entry.likeCount) */
    liked: function () { return state.liked.slice(); },
    isLiked: function (id) { return state.liked.indexOf(id) > -1; },
    toggleLiked: function (id) {
      var i = state.liked.indexOf(id);
      if (i > -1) state.liked.splice(i, 1); else state.liked.push(id);
      persist("liked");
      return i < 0;
    },

    /* Política de edición (ver policy.js): estado de un elemento propio. */
    lastError: function () { return lastErr; },
    statusOf: function (kind, item) { return P.status(kind, item, state.meta); },
    editStatus: function (kind, id) {
      var list = kind === "entry" ? state.entries : kind === "topic" ? state.topics : state.comments;
      var i = indexOfId(list, id);
      return i < 0 ? null : P.status(kind, list[i], state.meta);
    },

    /* Borradores del editor (clave verba.v2.drafts). Devuelven false si no se pudo escribir;
       nunca avisan por errorHandler porque se guardan con frecuencia. */
    draft: function (slot) {
      var d = state.drafts[slot];
      return d ? { doc: d.doc, text: d.text, title: d.title, savedAt: d.savedAt } : null;
    },
    setDraft: function (slot, d) {
      var one = cleanDrafts((function () { var o = {}; o[slot] = Object.assign({}, d, { savedAt: new Date().toISOString() }); return o; })());
      if (!one[slot]) return false;
      var next = Object.assign({}, state.drafts);
      next[slot] = one[slot];
      var slots = Object.keys(next);
      if (slots.length > LIMITS.draftSlots) {
        slots.sort(function (a, b) { return next[a].savedAt < next[b].savedAt ? -1 : 1; });
        slots.slice(0, slots.length - LIMITS.draftSlots).forEach(function (k) { if (k !== slot) delete next[k]; });
      }
      try {
        root.localStorage.setItem(KEYS.drafts, JSON.stringify(next));
        state.drafts = next;
        return true;
      } catch (e) {
        return false;
      }
    },
    clearDraft: function (slot) {
      if (!state.drafts[slot]) return true;
      var next = Object.assign({}, state.drafts);
      delete next[slot];
      try { root.localStorage.setItem(KEYS.drafts, JSON.stringify(next)); } catch (e) { return false; }
      state.drafts = next;
      return true;
    },

    /* Respaldo .json */
    exportBackup: function () {
      return {
        app: "verba",
        schema: D.SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        signature: api.signature(),
        theme: api.theme(),
        profile: api.profile(),
        prefs: api.prefs(),
        privacy: api.privacy(),
        entries: state.entries,
        comments: state.comments,
        topics: state.topics,
        saved: state.saved,
        liked: state.liked
      };
    },
    exportJSON: function () { return JSON.stringify(api.exportBackup(), null, 2); },

    /** Suma un respaldo a lo existente de forma atómica. Lanza Error con un mensaje claro si falla o no hay espacio. */
    importBackup: function (text) {
      if (typeof text !== "string" || !text.trim()) throw new Error("El archivo no es un JSON válido.");
      var data;
      try { data = JSON.parse(text); } catch (e) { throw new Error("El archivo no es un JSON válido."); }
      if (!data || typeof data !== "object" || Array.isArray(data) || data.app !== "verba") {
        throw new Error("Este archivo no parece un respaldo de Verba.");
      }
      if (typeof data.schema === "number" && data.schema > D.SCHEMA_VERSION) {
        throw new Error("El respaldo es de una versión más nueva de Verba.");
      }

      var next = JSON.parse(JSON.stringify(state));
      var result = {
        entries: 0, comments: 0, topics: 0, saved: 0, theme: null, locked: 0
      };
      function hooksFor(kind, adopt, keepMeta) {
        return {
          canReplace: function (old, item) {
            return P.status(kind, old, next.meta).state !== "locked" || contentSig(kind, old) === contentSig(kind, item);
          },
          onSkip: function () { result.locked++; },
          adopt: adopt,
          keepMeta: keepMeta
        };
      }
      result.entries = mergeList(next.entries, data.entries, sanitizeEntry, hooksFor("entry",
        function (item) {                         // un escrito nuevo no trae plazos especiales de otro dispositivo
          item.legacy = false;
          if (item.visibility === "public" && !item.publishedAt) item.publishedAt = item.createdAt;
        },
        function (old, item) {                    // los metadatos de publicación del existente no se tocan
          item.createdAt = old.createdAt; item.publishedAt = old.publishedAt; item.legacy = old.legacy;
          if (item.visibility === "public" && !item.publishedAt) item.publishedAt = old.createdAt;
        }));
      result.comments = mergeList(next.comments, data.comments, sanitizeComment, hooksFor("comment", null, function (old, item) { item.createdAt = old.createdAt; }));
      result.topics = mergeList(next.topics, data.topics, sanitizeTopic, hooksFor("topic", null, function (old, item) { item.createdAt = old.createdAt; }));
      sanitizeIds(data.saved).forEach(function (id) {
        if (next.saved.indexOf(id) === -1) { next.saved.push(id); result.saved++; }
      });
      sanitizeIds(data.liked).forEach(function (id) {
        if (next.liked.indexOf(id) === -1) next.liked.push(id);
      });

      var m = next.meta;
      if (data.signature && !m.signature) m.signature = str(data.signature, LIMITS.name);
      var pf = data.profile && typeof data.profile === "object" ? data.profile : null;
      if (pf) {
        var h = normalizeHandle(pf.handle);
        if (!m.handle && h && api.isValidHandle(h)) m.handle = h;
        if (!m.bio && pf.bio) m.bio = cleanBio(pf.bio);
        if (!m.location && pf.location) m.location = str(pf.location, 80);
        if (!m.signature && pf.signature) m.signature = str(pf.signature, LIMITS.name);
      }
      if (data.prefs && !m.prefs) m.prefs = cleanPrefs(data.prefs);
      if (data.privacy && !m.privacy) m.privacy = cleanPrivacy(data.privacy);
      if (typeof data.theme === "string" && THEME_IDS.indexOf(data.theme) > -1) {
        m.theme = data.theme;
        result.theme = data.theme;
      }

      var keyNames = ["entries", "comments", "topics", "saved", "liked", "meta"];
      var prevRaw = {};
      var written = [];
      keyNames.forEach(function (k) {
        try { prevRaw[k] = root.localStorage.getItem(KEYS[k]); } catch (e) { prevRaw[k] = null; }
      });

      try {
        keyNames.forEach(function (k) {
          root.localStorage.setItem(KEYS[k], JSON.stringify(next[k]));
          written.push(k);
        });
      } catch (err) {
        written.forEach(function (k) {
          try {
            if (prevRaw[k] == null) root.localStorage.removeItem(KEYS[k]);
            else root.localStorage.setItem(KEYS[k], prevRaw[k]);
          } catch (rollbackErr) { /* mejor esfuerzo al revertir */ }
        });
        errorHandler(err);
        throw new Error(isQuota(err)
          ? "No se pudo importar: no hay espacio suficiente en este dispositivo."
          : "No se pudo guardar el respaldo en el almacenamiento local.");
      }

      state = next;
      return result;
    }
  };

  V.storage = api;
})(window);
