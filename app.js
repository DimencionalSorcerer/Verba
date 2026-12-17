/* ==========================================================================
   Verba · app.js
   Estado, vistas y eventos. Depende de data.js y storage.js (en ese orden).

   Reglas del archivo:
   - Todo texto que escribe una persona pasa por esc() antes de entrar en HTML.
   - Las vistas son funciones que devuelven HTML; la interacción se resuelve
     con delegación de eventos (data-act en clics, data-form en envíos).
   - entryCard() es la única plantilla de tarjeta de lectura.
   ========================================================================== */
(function () {
  "use strict";

  var D = Verba.data;
  var ST = Verba.storage;

  /* En false, la app arranca solo con el catálogo y lo que crea la persona. */
  var USE_MOCK = true;

  var LOCAL = D.LOCAL_USER_ID;
  var KINDS = D.KINDS;
  var FILTERS = [["all", "Todo"], ["poem", "Poema"], ["philosophy", "Filosofía"], ["quote", "Frase"], ["reflection", "Reflexión"]];
  var VIEWS = ["today", "community", "tertulia", "library", "settings"];
  var DAILY_MIN = 10, DAILY_MAX = 600;
  var LOCATIONS = ["", "República Dominicana", "Argentina", "Bolivia", "Chile", "Colombia", "Costa Rica", "Cuba", "Ecuador", "El Salvador", "España", "Estados Unidos", "Guatemala", "Honduras", "México", "Nicaragua", "Panamá", "Paraguay", "Perú", "Puerto Rico", "Uruguay", "Venezuela", "Otro país"];
  var THEMES = [
    ["dark", "Nocturno", ["#070b10", "#101922", "#8fc4b8"]],
    ["oled", "OLED", ["#000000", "#080c10", "#8fc4b8"]],
    ["sepia", "Papel cálido", ["#e9e1d2", "#f5efe4", "#2e6f65"]],
    ["amber", "Ámbar", ["#0d0905", "#1a130c", "#e0a94e"]],
    ["forest", "Bosque", ["#060d0a", "#0f1b16", "#d9d2b6"]],
    ["ink", "Tinta", ["#dfe3e8", "#eef0f3", "#2c4a7c"]]
  ];
  var FONT_OPTS = [["compact", "Compacto"], ["standard", "Estándar"], ["wide", "Amplio"]];
  var VIS_OPTS = [["public", "Público"], ["private", "Privado / Borrador"]];
  var RESET_WORD = "BORRAR";
  var FREQ_OPTS = [["1", "1 vez al día"], ["2", "2 veces al día"], ["3", "3 veces al día"]];
  var FREQ_HINT = {
    1: "Cambia a medianoche.",
    2: "Cambia a medianoche y a mediodía.",
    3: "Cambia a medianoche, a las 8:00 a. m. y a las 4:00 p. m."
  };

  var FORMATS = [["square", "Cuadrada"], ["story", "Historia"]];
  var SIZES = { square: [1080, 1080], story: [1080, 1920] };
  var SHARE_COLORS = {
    dark:   { name: "Nocturno",     bg: "#070b10", ink: "#e9eef0", soft: "#8fa1ab", accent: "#8fc4b8" },
    oled:   { name: "OLED",         bg: "#000000", ink: "#eef2f5", soft: "#96a8b3", accent: "#8fc4b8" },
    sepia:  { name: "Papel cálido", bg: "#e9e1d2", ink: "#241f1a", soft: "#665c52", accent: "#2e6f65" },
    amber:  { name: "Ámbar",        bg: "#0d0905", ink: "#f1e6d3", soft: "#b09c82", accent: "#e0a94e" },
    forest: { name: "Bosque",       bg: "#060d0a", ink: "#e8efe6", soft: "#8fa89a", accent: "#d9d2b6" },
    ink:    { name: "Tinta",        bg: "#dfe3e8", ink: "#161d2b", soft: "#586275", accent: "#2c4a7c" }
  };

  var S = {
    view: "today",
    off: 0,            // desplazamiento sobre la lectura de hoy
    filter: "all",     // filtro de Comunidad
    query: "",         // búsqueda de Comunidad
    lib: "saved",      // sub-sección de Biblioteca
    topicId: null,     // tema activo de Tertulia
    replyTo: null,     // id del comentario al que se está respondiendo
    panel: null,       // función que devuelve {title, html} mientras hay un panel abierto
    opener: null,      // elemento que abrió el panel (para devolverle el foco)
    share: null,       // estado del panel «Compartir como imagen»
  };

  var uid = 0;

  /* ---------- Utilidades ---------- */

  function $(sel) { return document.querySelector(sel); }
  function syncThemeColor() {
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
  }

  function applyTheme(theme) {
    var next = ST.setTheme(theme);
    document.documentElement.setAttribute("data-theme", next);
    syncThemeColor();
    return next;
  }
  
  function applyReading() {
    document.documentElement.setAttribute("data-reading", ST.prefs().fontSize);
  }
  syncThemeColor();

  function initials(name) {
    var p = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!p.length) return "T";
    return (p[0].charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : "")).toUpperCase();
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function norm(s) { return String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }

  function hash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  function dayNumber() {
    var n = new Date();
    return Math.floor(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / 864e5);
  }

  function fmtDate(iso) { return new Date(iso).toLocaleDateString("es-DO", { day: "numeric", month: "short" }); }

  function fontSize(n) { return n < 50 ? 30 : n < 90 ? 26 : n < 140 ? 23 : n < 200 ? 20 : 17; }

  function userName(id) {
    if (id === LOCAL) return "Tú";
    var u = D.MOCK.users.filter(function (x) { return x.id === id; })[0];
    return u ? u.name : "";
  }

  var toastTimer;
  function toast(msg) {
    var t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2200);
  }

  function copyText(txt) {
    function fallback() {
      var a = document.createElement("textarea");
      a.value = txt; a.style.position = "fixed"; a.style.opacity = "0";
      document.body.appendChild(a); a.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { /* sin permiso */ }
      document.body.removeChild(a);
      toast(ok ? "Copiado" : "No se pudo copiar");
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function () { toast("Copiado"); }, fallback);
    } else {
      fallback();
    }
  }

  /* ---------- Acceso a datos (catálogo + mock + lo guardado) ---------- */

  function mock(list) { return USE_MOCK ? list : []; }
  function allEntries() { return D.CATALOG.concat(mock(D.MOCK.entries), ST.entries()); }
  function allComments() { return mock(D.MOCK.comments).concat(ST.comments()); }
  function allTopics() { return mock(D.MOCK.topics).concat(ST.topics()); }

  function entryById(id) { return allEntries().filter(function (e) { return e.id === id; })[0]; }
  function topicById(id) { return allTopics().filter(function (t) { return t.id === id; })[0]; }

  function commentsFor(type, id) {
    return allComments()
      .filter(function (c) { return c.targetType === type && c.targetId === id; })
      .sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : 1; });
  }

  function newestFirst(a, b) { return a.createdAt < b.createdAt ? 1 : -1; }

  function sig(e) { return e.authorName + (e.source ? ", " + e.source : ""); }

  /* Lecturas que pueden salir en "Hoy". En local no hay moderación: un escrito
     público marcado como candidato entra directo en la rotación. Con backend,
     solo entrarían los que alguien apruebe ("featured"). */
  function dailyPool() {
    return allEntries()
      .filter(function (e) { return e.publishedBy !== LOCAL || ST.privacy().dailyEligible; })
      .filter(function (e) { return e.visibility === "public" && e.dailyCandidate && e.dailyStatus !== "none"; })
      .sort(function (a, b) { return hash(a.id) - hash(b.id); });
  }

   /* Número de tramo: con n cambios al día, el día se divide en n bloques iguales (24, 12 u 8 h). */
  function slotNumber() {
    var n = ST.prefs().dailyFreq;
    return dayNumber() * n + Math.floor(new Date().getHours() / (24 / n));
  }

  function nextChangeLabel() {
    var step = 24 / ST.prefs().dailyFreq, now = new Date();
    var next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), (Math.floor(now.getHours() / step) + 1) * step);
    return next.getDate() !== now.getDate()
      ? "Próxima lectura a medianoche"
      : "Próxima lectura a las " + next.toLocaleTimeString("es-DO", { hour: "numeric", minute: "2-digit" });
  }

   /* Evita el mismo autor dos veces seguidas (determinista: mismo resultado para la misma lista). */
  function spreadAuthors(list) {
    var out = list.slice();
    for (var i = 1; i < out.length; i++) {
      if (out[i].authorName !== out[i - 1].authorName) continue;
      for (var j = i + 1; j < out.length; j++) {
        if (out[j].authorName !== out[i - 1].authorName) { var t = out[i]; out[i] = out[j]; out[j] = t; break; }
      }
    }
    return out;
  }

  /* Cada vuelta completa del catálogo usa un orden distinto (la semilla incluye el número de vuelta). */
  function currentDaily() {
    var pool = dailyPool(), n = pool.length;
    var slot = slotNumber() + S.off;
    var cycle = Math.floor(slot / n);
    var order = spreadAuthors(pool.slice().sort(function (a, b) {
      return hash(a.id + ":" + cycle) - hash(b.id + ":" + cycle);
    }));
    return order[((slot % n) + n) % n];
  }

  function dailyIssue(text, visibility) {
    if (visibility !== "public") return "Para proponerlo a Hoy, el texto debe ser público.";
    if (text.length < DAILY_MIN) return "Para proponerlo a Hoy, escribe al menos " + DAILY_MIN + " caracteres.";
    if (text.length > DAILY_MAX) return "Para proponerlo a Hoy, usa máximo " + DAILY_MAX + " caracteres.";
    return "";
  }

  /* ---------- Plantillas reutilizables ---------- */

  function sharedBy(e) {
    if (e.publishedBy === D.CATALOG_PUBLISHER) return "";
    var who = userName(e.publishedBy);
    return who && who !== e.authorName ? "Compartido por " + who : "";
  }

  function statusBadges(e) {
    var out = "";
    if (e.visibility === "private") out += '<span class="badge badge--quiet">Privado</span>';
    if (e.dailyStatus === "featured") out += '<span class="badge">Destacada del día</span>';
    else if (e.dailyStatus === "candidate" && e.publishedBy !== D.CATALOG_PUBLISHER) out += '<span class="badge badge--quiet">Candidata a Hoy</span>';
    return out;
  }

  function actBtn(act, id, label, extra) {
    return '<button class="btn btn--text' + (extra || "") + '" data-act="' + act + '" data-id="' + esc(id) + '">' + label + "</button>";
  }

  /* Tarjeta de lectura. opts.bare omite el pie de acciones. */
  function entryCard(e, opts) {
    var saved = ST.isSaved(e.id);
    var n = commentsFor("entry", e.id).length;
    var count = e.savedCount + (saved ? 1 : 0);
    var by = [sig(e), sharedBy(e)].filter(Boolean).join(" · ");
    var foot = "";

    if (!(opts && opts.bare)) {
      foot = '<div class="post__foot">' +
        actBtn("save", e.id, (saved ? "♥ Guardada" : "♡ Guardar") + (count ? " · " + count : "")) +
        actBtn("copy", e.id, "Copiar") +
        actBtn("shareImage", e.id, "Imagen") +
        actBtn("comments", e.id, "Comentarios (" + n + ")");
      if (ST.hasEntry(e.id)) foot += actBtn("edit", e.id, "Editar") + actBtn("del", e.id, "Eliminar", " btn--danger");
      foot += "</div>";
    }

    return '<article class="post surface">' +
      '<div class="post__head"><span class="badge badge--quiet">' + esc(KINDS[e.kind]) + "</span><span>" + statusBadges(e) + "</span></div>" +
      (e.title ? '<h3 class="post__title">' + esc(e.title) + "</h3>" : "") +
      '<p class="post__text">' + esc(e.text) + "</p>" +
      '<div class="orn" aria-hidden="true"></div>' +
      '<p class="post__by">' + esc(by) + "</p>" +
      (e.tags.length ? '<div class="post__tags tags">' + e.tags.map(function (t) { return '<span class="tag">#' + esc(t) + "</span>"; }).join("") + "</div>" : "") +
      foot + "</article>";
  }

  function chipsHtml(items, active, act) {
    return items.map(function (it) {
      return '<button class="chip" data-act="' + act + '" data-id="' + it[0] + '" aria-pressed="' + (it[0] === active) + '">' + esc(it[1]) + "</button>";
    }).join("");
  }

  function commentForm(type, targetId, parentId, placeholder) {
    var id = "cm-" + (++uid);
    return '<form class="reply-form" data-form="comment" data-type="' + type + '" data-target="' + esc(targetId) + '" data-parent="' + esc(parentId || "") + '">' +
      '<label class="sr-only" for="' + id + '">' + esc(placeholder) + "</label>" +
      '<textarea id="' + id + '" name="text" maxlength="' + ST.LIMITS.comment + '" placeholder="' + esc(placeholder) + '" required></textarea>' +
      '<button class="btn btn--sm" type="submit">Enviar</button></form>';
  }

  /* Hilo de comentarios con un nivel de respuestas. */
  function threadHtml(type, targetId, closed) {
    var all = commentsFor(type, targetId);
    var ids = {};
    all.forEach(function (c) { ids[c.id] = true; });
    var roots = all.filter(function (c) { return !c.parentId || !ids[c.parentId]; });

    function item(c, isReply) {
      var foot = "";
      if (!isReply && !closed) foot += actBtn("reply", c.id, "Responder");
      if (c.publishedBy === LOCAL && ST.comments().some(function (x) { return x.id === c.id; })) foot += actBtn("delComment", c.id, "Eliminar", " btn--danger");
      var kids = isReply ? "" : all.filter(function (k) { return k.parentId === c.id; }).map(function (k) { return item(k, true); }).join("");
      return '<div class="comment' + (isReply ? " comment--reply" : "") + '">' +
        '<div class="comment__meta"><b>' + esc(c.authorName) + "</b> · " + esc(fmtDate(c.createdAt)) + "</div>" +
        '<p class="comment__text">' + esc(c.text) + "</p>" +
        (foot ? '<div class="comment__foot">' + foot + "</div>" : "") +
        (!isReply && S.replyTo === c.id ? commentForm(type, targetId, c.id, "Tu respuesta") : "") +
        kids + "</div>";
    }

    var list = roots.length ? roots.map(function (c) { return item(c, false); }).join("") : '<p class="empty">Aún no hay comentarios. Sé la primera persona en opinar.</p>';
    return '<div class="thread">' + list + "</div>" +
    (closed ? '<p class="muted">' + esc(typeof closed === "string" ? closed : "Este tema está cerrado.") + "</p>" : commentForm(type, targetId, null, "Escribe un comentario"));
  }

  /* ---------- Vistas ---------- */

    function greetingHtml() {
    var h = new Date().getHours();
    var p = h >= 5 && h < 12 ? ["Buenos días", "mañana"]
      : h >= 12 && h < 19 ? ["Buenas tardes", "tarde"]
      : ["Buenas noches", "noche"];
    var n = ST.signature().trim();
    var first = n !== "Tú" && n.split(/\s+/).length === 1 ? n : "";
    return '<div class="greeting"><h2 class="greeting__title">' + p[0] + (first ? ", " + esc(first) : "") + "</h2>" +
      '<p class="muted">Una lectura para esta ' + p[1] + ".</p></div>";
  }

  function renderToday() {
    var e = currentDaily();
    var saved = ST.isSaved(e.id);
    var n = commentsFor("entry", e.id).length;
    var sub = [e.title, e.source, sharedBy(e)].filter(Boolean).join(" · ");
    var date = S.off === 0
      ? "Hoy, " + new Date().toLocaleDateString("es-DO", { weekday: "long", day: "numeric", month: "long" })
      : "Navegando";

    $("#view-today").innerHTML =
      '<div class="today">' + (S.off === 0 ? greetingHtml() : "") +
        '<div class="today__meta"><span>' + esc(date) + "</span><span>" + esc(KINDS[e.kind]) + "</span></div>" +
        '<div class="today__body"><blockquote class="quote" style="font-size:calc(' + fontSize(e.text.length) + 'px * var(--read-scale, 1))">' + esc(e.text) + "</blockquote></div>" +
        '<div class="orn" aria-hidden="true"></div>' +
        '<div class="byline"><b>' + esc(e.authorName) + "</b>" + (sub ? "<span>" + esc(sub) + "</span>" : "") + "</div>" +
        '<div class="actions">' +
          '<button class="btn" data-act="prev">‹ Anterior</button>' +
          '<button class="btn' + (saved ? " btn--on" : "") + '" data-act="save" data-id="' + esc(e.id) + '">' + (saved ? "♥ Guardada" : "♡ Guardar") + "</button>" +
          '<button class="btn" data-act="copy" data-id="' + esc(e.id) + '">Copiar</button>' +
          '<button class="btn" data-act="next">Sig. ›</button>' +
        "</div>" +
        '<div class="row center" style="gap:var(--gap-3)">' + actBtn("comments", e.id, "Comentarios (" + n + ")") + actBtn("shareImage", e.id, "Compartir imagen") + "</div>" +
        (S.off === 0 ? '<p class="muted" style="text-align:center">' + esc(nextChangeLabel()) + "</p>" : "") +
      "</div>";
  }

  function communityList() {
    var q = norm(S.query.trim());
    return allEntries()
      .filter(function (e) { return e.visibility === "public" && e.publishedBy !== D.CATALOG_PUBLISHER; })
      .filter(function (e) { return S.filter === "all" || e.kind === S.filter; })
      .filter(function (e) { return !q || norm([e.text, e.title, e.authorName, e.source, e.tags.join(" ")].join(" ")).indexOf(q) > -1; })
      .sort(newestFirst);
  }

  function renderFeed() {
    var list = communityList();
    $("#feed").innerHTML = list.length
      ? list.map(function (e) { return entryCard(e); }).join("")
      : '<p class="empty">' + (S.query || S.filter !== "all" ? "No hay escritos con ese filtro." : "Aún no hay escritos públicos. Publica el primero con «Publicar».") + "</p>";
  }

  function renderCommunity() {
    $("#view-community").innerHTML =
      '<div class="stack">' +
        '<div class="row"><label class="sr-only" for="search">Buscar por texto o autor</label>' +
          '<input id="search" type="search" class="grow" placeholder="Buscar por texto o autor" value="' + esc(S.query) + '"></div>' +
        '<div class="chips nowrap-scroll" role="group" aria-label="Tipo de escrito">' + chipsHtml(FILTERS, S.filter, "filter") + "</div>" +
        '<div class="feed" id="feed"></div>' +
      "</div>";
    renderFeed();
  }

  function activeTopic() {
    var t = topicById(S.topicId);
    if (t) return t;
    var open = allTopics().filter(function (x) { return x.status === "open"; }).sort(newestFirst);
    return open[0] || allTopics()[0] || null;
  }

  function snippet(e) {
    var line = e.text.split("\n")[0];
    return "“" + (line.length > 60 ? line.slice(0, 60) + "…" : line) + "” — " + e.authorName;
  }

  function renderTertulia() {
    var t = activeTopic();
    var head = '<div class="row"><h2 class="grow">Tertulia</h2>' +
      '<button class="btn btn--sm" data-act="randomTopic">Otro tema</button>' +
      '<button class="btn btn--sm" data-act="newTopic">Nuevo tema</button></div>';

    if (!t) {
      $("#view-tertulia").innerHTML = '<div class="stack">' + head + '<p class="empty">Aún no hay temas. Propón el primero con «Nuevo tema».</p></div>';
      return;
    }

    S.topicId = t.id;
    var related = t.entryIds.map(entryById).filter(Boolean);
    var others = allTopics().filter(function (x) { return x.id !== t.id; }).sort(newestFirst);

    $("#view-tertulia").innerHTML =
      '<div class="stack">' + head +
        '<article class="surface">' +
          '<h3 class="topic__title">' + esc(t.title) + "</h3>" +
          (t.prompt ? '<p class="topic__prompt">' + esc(t.prompt) + "</p>" : "") +
          (t.tags.length ? '<div class="tags" style="margin-top:10px">' + t.tags.map(function (g) { return '<span class="tag">#' + esc(g) + "</span>"; }).join("") + "</div>" : "") +
          '<div class="topic__meta"><span>' + esc(t.authorName) + " · " + esc(fmtDate(t.createdAt)) + "</span>" +
            (t.status === "closed" ? '<span class="badge badge--quiet">Cerrado</span>' : "") + "</div>" +
          (related.length ? '<div class="stack" style="margin-top:10px"><span class="muted">Lecturas relacionadas</span>' +
            related.map(function (e) { return actBtn("comments", e.id, esc(snippet(e))); }).join("") + "</div>" : "") +
          threadHtml("topic", t.id, t.status === "closed") +
        "</article>" +
        (others.length ? '<h3>Otros temas</h3>' + others.map(function (o) {
          var n = commentsFor("topic", o.id).length;
          return '<button class="topic surface" data-act="pickTopic" data-id="' + esc(o.id) + '"><span class="topic__title">' + esc(o.title) + '</span>' +
            '<span class="topic__meta">' + n + (n === 1 ? " comentario" : " comentarios") + "</span></button>";
        }).join("") : "") +
      "</div>";
  }

  function renderLibrary() {
    var saved = ST.saved().reverse().map(entryById).filter(Boolean);
    var allMine = allEntries().filter(function (e) { return e.publishedBy === LOCAL; }).sort(newestFirst);
    var published = allMine.filter(function (e) { return e.visibility !== "private"; });
    var drafts = allMine.filter(function (e) { return e.visibility === "private"; });
    var tabs = [
      ["saved", "Guardados (" + saved.length + ")"],
      ["mine", "Mis escritos (" + published.length + ")"],
      ["drafts", "Borradores (" + drafts.length + ")"]
    ];
    var body;

    if (S.lib === "saved") {
      body = saved.length
        ? '<div class="feed">' + saved.map(function (e) { return entryCard(e); }).join("") + "</div>"
        : '<p class="empty">Aún no guardas nada. Toca Guardar en cualquier lectura que te guste.</p>';
    } else if (S.lib === "mine") {
      body = published.length
        ? '<div class="feed">' + published.map(function (e) { return entryCard(e); }).join("") + "</div>"
        : '<p class="empty">Todavía no has publicado ningún escrito. Usa el botón + para empezar.</p>';
    } else {
      body = drafts.length
        ? '<div class="feed">' + drafts.map(function (e) { return entryCard(e); }).join("") + "</div>"
        : '<p class="empty">No tienes borradores guardados. Al escribir, elige visibilidad "Solo yo / Privado" para guardarlo aquí.</p>';
    }

    $("#view-library").innerHTML =
      '<div class="stack"><div class="chips nowrap-scroll" role="group" aria-label="Biblioteca">' + chipsHtml(tabs, S.lib, "lib") + "</div>" + body + "</div>";
  }
    /* ---------- Ajustes ---------- */

  function switchRow(key, label, hint, on) {
    return '<label class="switch"><span class="switch__text">' + esc(label) + '<span class="field__hint">' + esc(hint) + "</span></span>" +
      '<input type="checkbox" role="switch" data-pref="' + key + '"' + (on ? " checked" : "") + "></label>";
  }

  function chipRow(label, key, options, current) {
    return '<div class="field"><span class="field__label">' + esc(label) + '</span>' +
      '<div class="chips nowrap-scroll" role="group" aria-label="' + esc(label) + '">' +
      options.map(function (o) {
        return '<button class="chip" data-act="setPref" data-id="' + key + ":" + o[0] + '" aria-pressed="' + (o[0] === current) + '">' + esc(o[1]) + "</button>";
      }).join("") + "</div></div>";
  }

  function accountHtml() {
    return '<div class="surface stack"><div class="row"><h3 class="grow">Cuenta y sincronización</h3>' +
      '<span class="badge badge--quiet">Modo local · Sin sincronizar</span></div>' +
      '<p class="muted">Todo vive en este dispositivo y funciona sin conexión. Con una cuenta (próximamente) podrás sincronizar entre dispositivos y publicar con tu perfil.</p>' +
      '<button class="btn" data-act="account">Crear cuenta o iniciar sesión · Próximamente</button></div>';
  }

  function profileHtml() {
    var p = ST.profile(), L = ST.LIMITS;
    var locs = LOCATIONS.slice();
    if (p.location && locs.indexOf(p.location) < 0) locs.push(p.location);   // valor importado fuera de la lista
    return '<form class="surface form" data-form="profile" novalidate><h3>Perfil público de autor</h3>' +
      '<div class="row"><span class="avatar" id="avatar" aria-hidden="true">' + esc(initials(p.signature)) + "</span>" +
        '<div class="byline grow"><b id="prev-name">' + esc(p.signature) + '</b><span id="prev-handle">' + (p.handle ? "@" + esc(p.handle) : "Sin identificador") + "</span></div></div>" +
      '<div class="field"><label for="inp-signature">Firma de autor</label>' +
        '<input id="inp-signature" name="signature" maxlength="40" value="' + esc(p.signature === "Tú" ? "" : p.signature) + '" placeholder="Tu nombre o seudónimo" autocomplete="nickname"></div>' +
      '<div class="field"><label for="inp-handle">Identificador (@usuario)</label>' +
        '<input id="inp-handle" name="handle" maxlength="' + L.handle + '" value="' + esc(p.handle) + '" placeholder="usuario" autocapitalize="none" autocorrect="off" spellcheck="false">' +
        '<span class="field__hint">3 a ' + L.handle + " caracteres: minúsculas, números y guion bajo. Será único cuando existan las cuentas; por ahora solo se guarda aquí.</span></div>" +
      '<div class="field"><label for="inp-bio">Biografía breve</label>' +
        '<textarea id="inp-bio" name="bio" class="textarea--short" maxlength="' + L.bio + '">' + esc(p.bio) + "</textarea>" +
        '<span class="counter" id="bio-count">' + p.bio.length + "/" + L.bio + "</span></div>" +
      '<div class="field"><label for="inp-location">País (opcional)</label><select id="inp-location" name="location">' +
        locs.map(function (c) { return '<option value="' + esc(c) + '"' + (p.location === c ? " selected" : "") + ">" + esc(c || "Prefiero no compartir mi país") + "</option>"; }).join("") +
      "</select>" +
      '<span class="field__hint">Solo se guarda el país, nunca tu ciudad ni tu ubicación exacta. Cuando haya cuentas, se mostrará únicamente si eliges uno.</span></div>' +
      '<button class="btn btn--primary" type="submit" id="btn-profile">Guardar perfil</button></form>';
  }

  function readingHtml() {
    var cur = ST.theme(), pr = ST.prefs();
    var themes = THEMES.map(function (t) {
      return '<button class="theme-opt" data-act="setTheme" data-id="' + t[0] + '" aria-pressed="' + (t[0] === cur) + '">' +
        '<span class="swatch" aria-hidden="true">' + t[2].map(function (c) { return '<i style="background:' + c + '"></i>'; }).join("") + "</span>" +
        "<span>" + esc(t[1]) + "</span></button>";
    }).join("");
    return '<div class="surface stack"><h3>Lectura y escritura</h3>' +
      '<div class="field"><span class="field__label">Apariencia</span><div class="theme-grid" role="group" aria-label="Tema visual">' + themes + "</div></div>" +
      chipRow("Tamaño de letra de lectura", "fontSize", FONT_OPTS, pr.fontSize) +
      '<p class="post__text">La lectura se ajusta a tu medida.</p>' +
      chipRow("Visibilidad al crear un escrito", "defaultVisibility", VIS_OPTS, pr.defaultVisibility) + "</div>" +
      chipRow("Cambio de la lectura de Hoy", "dailyFreq", FREQ_OPTS, String(pr.dailyFreq)) +
      '<p class="field__hint">' + esc(FREQ_HINT[pr.dailyFreq]) + "</p>" +
    '</div>';
  }

  function privacyHtml() {
    var pv = ST.privacy(), blocked = ST.blocked();
    var list = blocked.length
      ? blocked.map(function (b) {
          return '<div class="row"><span class="grow">' + esc(b.name) + ' <span class="muted">· ' + (b.kind === "blocked" ? "bloqueado" : "silenciado") + "</span></span>" +
            actBtn("unblock", b.id, "Quitar") + "</div>";
        }).join("")
      : '<p class="muted">No has silenciado ni bloqueado a nadie. Cuando haya comunidad con cuentas, podrás gestionarlo desde aquí.</p>';
    return '<div class="surface stack"><h3>Privacidad y moderación</h3>' +
      switchRow("allowComments", "Permitir comentarios en mis escritos públicos", "Si lo apagas, tus escritos se leen sin formulario de comentarios.", pv.allowComments) +
      switchRow("dailyEligible", "Permitir que mis textos sean destacados en Hoy", "Si lo apagas, tus textos salen de la rotación de Hoy.", pv.dailyEligible) +
      '<div class="stack"><span class="field__label">Autores silenciados y bloqueados</span>' + list + "</div></div>";
  }

  function dataHtml() {
    var es = ST.entries(), pub = es.filter(function (e) { return e.visibility === "public"; }).length;
    var last = ST.lastBackup();
    var stats = [["Publicados", pub], ["Borradores", es.length - pub], ["Guardados", ST.saved().length], ["Comentarios", ST.comments().length], ["Temas", ST.topics().length]];
    return '<div class="surface stack"><h3>Respaldo y control de datos</h3>' +
      '<div class="stats">' + stats.map(function (s) { return '<div class="stat"><b>' + s[1] + "</b><span>" + s[0] + "</span></div>"; }).join("") + "</div>" +
      '<p class="muted">Último respaldo: ' + (last ? esc(new Date(last).toLocaleDateString("es-DO", { day: "numeric", month: "short", year: "numeric" })) : "nunca") +
      ". Al importar, el archivo se suma a lo que ya tienes en este dispositivo.</p>" +
      '<button class="btn btn--primary" data-act="export">Exportar respaldo</button>' +
      '<button class="btn" data-act="import">Importar respaldo</button>' +
      '<button class="btn btn--text btn--danger" data-act="resetData">Restablecer datos locales…</button></div>';
  }

  function resetPanelHtml() {
    return '<form class="form" data-form="reset">' +
      "<p>Se borrarán de este dispositivo tus escritos, borradores, comentarios, temas y guardados. El catálogo de Verba no se toca. No se puede deshacer.</p>" +
      '<button class="btn" type="button" data-act="export">Descargar un respaldo antes</button>' +
      '<label class="check"><input type="checkbox" name="profile"><span>También restablecer perfil, apariencia y preferencias</span></label>' +
      '<div class="field"><label for="r-word">Escribe ' + RESET_WORD + ' para confirmar</label><input id="r-word" name="word" autocomplete="off" autocapitalize="characters"></div>' +
      '<button class="btn btn--primary btn--warn" type="submit" id="r-go" disabled>Restablecer datos locales</button></form>';
  }

  function syncProfilePreview() {
    var s = $("#inp-signature"), h = $("#inp-handle");
    if (!s || !h) return;
    var name = s.value.trim() || "Tú";
    $("#avatar").textContent = initials(name);
    $("#prev-name").textContent = name;
    $("#prev-handle").textContent = h.value ? "@" + h.value : "Sin identificador";
  }

  function renderSettings() {
    $("#view-settings").innerHTML = '<div class="stack">' + accountHtml() + profileHtml() + readingHtml() + privacyHtml() + dataHtml() + "</div>";
  }
  var RENDER = { today: renderToday, community: renderCommunity, tertulia: renderTertulia, library: renderLibrary, settings: renderSettings};

  function setView(name) {
    S.view = name;
    S.replyTo = null;
    VIEWS.forEach(function (v) {
      var on = v === name;
      $("#view-" + v).hidden = !on;
      var tab = $("#tab-" + v);
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
    });
    RENDER[name]();
    $(".views").scrollTop = 0;
  }

  function refresh() {
    RENDER[S.view]();
    if (S.panel) showPanel(false);
  }

  /* ---------- Panel (hoja a pantalla completa) ---------- */

  function showPanel(focusTitle) {
    var p = $("#panel");
    if (!S.panel) { p.hidden = true; return; }
    var keep = p.scrollTop;
    var content = S.panel();
    p.innerHTML = '<div class="panel__head"><h2 id="panelTitle" tabindex="-1">' + esc(content.title) + '</h2>' +
      '<button class="btn btn--sm" data-act="close">Cerrar</button></div>' + content.html;
    p.hidden = false;
    Array.prototype.forEach.call(p.querySelectorAll('form[data-form="entry"]'), syncEntryForm);
    p.scrollTop = focusTitle ? 0 : keep;
    if (focusTitle) $("#panelTitle").focus();
  }

  function openPanel(render) {
    S.opener = document.activeElement;
    S.panel = render;
    showPanel(true);
  }

  function closePanel() {
    S.panel = null;
    S.replyTo = null;
    if (S.share) { if (S.share.url) URL.revokeObjectURL(S.share.url); S.share = null; }
    $("#panel").hidden = true;
    RENDER[S.view]();
    if (S.opener && document.body.contains(S.opener)) S.opener.focus();
  }

    function commentsPanel(entryId) {
    var e = entryById(entryId);
    if (!e) return { title: "Comentarios", html: '<p class="empty">Esta lectura ya no existe.</p>' };
    var off = e.publishedBy === LOCAL && !ST.privacy().allowComments
      ? "Los comentarios están desactivados en tus escritos (Ajustes › Privacidad)." : false;
    return { title: "Comentarios", html: entryCard(e, { bare: true }) + threadHtml("entry", e.id, off) };
  }

  /* ---------- Formularios ---------- */

  function entryFormHtml(entry, preset) {
    var v = entry || {
      kind: "poem", title: "", text: "", authorName: ST.signature(), source: "", tags: [],
      visibility: (preset && preset.visibility) || "private",
      dailyCandidate: !!(preset && preset.daily)
    };
    var kinds = Object.keys(KINDS).map(function (k) {
      return '<option value="' + k + '"' + (k === v.kind ? " selected" : "") + ">" + esc(KINDS[k]) + "</option>";
    }).join("");
    var hasMore = v.title || v.source || v.tags.length;
    var L = ST.LIMITS;

    return '<form class="form" data-form="entry" data-id="' + esc(entry ? entry.id : "") + '">' +
      '<div class="field"><label for="f-kind">Tipo</label><select id="f-kind" name="kind">' + kinds + "</select></div>" +
      '<div class="field"><label for="f-text">Texto</label><textarea id="f-text" name="text" maxlength="' + L.text + '" placeholder="Escribe aquí…" required>' + esc(v.text) + "</textarea></div>" +
      '<div class="field"><label for="f-author">Autor o firma</label><input id="f-author" name="authorName" maxlength="' + L.name + '" value="' + esc(v.authorName) + '"></div>' +
      '<div class="field"><span class="field__label" id="f-vis">Quién puede verlo</span>' +
        '<div class="segmented" role="radiogroup" aria-labelledby="f-vis">' +
          '<label><input type="radio" name="visibility" value="private"' + (v.visibility === "private" ? " checked" : "") + "><span>Solo yo</span></label>" +
          '<label><input type="radio" name="visibility" value="public"' + (v.visibility === "public" ? " checked" : "") + "><span>Público</span></label>" +
        "</div></div>" +
      '<label class="check"><input type="checkbox" name="daily"' + (v.dailyCandidate ? " checked" : "") + ">" +
        '<span>Candidato a Fragmento Diario<br><span class="field__hint">Solo textos públicos de ' + DAILY_MIN + " a " + DAILY_MAX + " caracteres.</span></span></label>" +
      '<details class="more"' + (hasMore ? " open" : "") + "><summary>Más detalles</summary><div class=\"form\">" +
        '<div class="field"><label for="f-title">Título (opcional)</label><input id="f-title" name="title" maxlength="' + L.title + '" value="' + esc(v.title) + '"></div>' +
        '<div class="field"><label for="f-source">Obra o fuente (opcional)</label><input id="f-source" name="source" maxlength="' + L.source + '" value="' + esc(v.source) + '"></div>' +
        '<div class="field"><label for="f-tags">Temas, separados por coma</label><input id="f-tags" name="tags" value="' + esc(v.tags.join(", ")) + '"></div>' +
      "</div></details>" +
      '<button class="btn btn--primary" type="submit">' + (entry ? "Guardar cambios" : "Guardar escrito") + "</button></form>";
  }

  /* La casilla de candidato solo aplica a textos públicos. */
  function syncEntryForm(form) {
    var pub = form.elements.visibility.value === "public";
    var daily = form.elements.daily;
    daily.disabled = !pub;
    if (!pub) daily.checked = false;
  }

  function openEntryForm(entry, preset) {
    openPanel(function () { return { title: entry ? "Editar escrito" : "Nuevo escrito", html: entryFormHtml(entry, preset) }; });
  }

  function topicFormHtml() {
    var L = ST.LIMITS;
    return '<form class="form" data-form="topic">' +
      '<div class="field"><label for="t-title">Pregunta o tema</label><input id="t-title" name="title" maxlength="' + L.topicTitle + '" placeholder="¿Qué quieres conversar?" required></div>' +
      '<div class="field"><label for="t-prompt">Contexto (opcional)</label><textarea id="t-prompt" class="textarea--short" name="prompt" maxlength="' + L.topicPrompt + '"></textarea></div>' +
      '<div class="field"><label for="t-tags">Temas, separados por coma</label><input id="t-tags" name="tags"></div>' +
      '<button class="btn btn--primary" type="submit">Abrir tema</button></form>';
  }

  function val(fd, key) { return String(fd.get(key) || "").trim(); }

    /* ---------- Compartir como imagen ---------- */

  function wrapLines(ctx, text, maxW) {
    var out = [];
    String(text).split("\n").forEach(function (para) {
      if (!para.trim()) { out.push(""); return; }
      var line = "";
      para.split(/\s+/).forEach(function (w) {
        var test = line ? line + " " + w : w;
        if (line && ctx.measureText(test).width > maxW) { out.push(line); line = w; } else line = test;
      });
      out.push(line);
    });
    return out;
  }

  function ensureFonts() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    return Promise.all([
      document.fonts.load("600 40px Fraunces"),
      document.fonts.load("400 40px Literata"),
      document.fonts.load('400 30px "Instrument Sans"')
    ]).catch(function () {});
  }

  function drawShareCard(e, styleId, format) {
    var c = SHARE_COLORS[styleId] || SHARE_COLORS.dark;
    var size = SIZES[format] || SIZES.square, W = size[0], H = size[1];
    var cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    var ctx = cv.getContext("2d");
    var M = 100, maxW = W - 2 * M;

    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, W, H);

    /* Comilla decorativa */
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = c.accent;
    ctx.globalAlpha = 0.6;
    ctx.font = "600 200px Fraunces, Literata, Georgia, serif";
    ctx.fillText("\u201C", M - 8, M + 150);
    ctx.globalAlpha = 1;

    /* Texto: baja el tamaño hasta que quepa */
    var areaTop = M + 130, areaBottom = H - M - 60, authorH = 170;
    var maxTextH = areaBottom - areaTop - authorH;
    var fs = format === "story" ? 84 : 76, lh, lines;
    while (true) {
      ctx.font = "400 " + fs + "px Literata, Georgia, serif";
      lh = Math.round(fs * 1.4);
      lines = wrapLines(ctx, e.text, maxW);
      if (lines.length * lh <= maxTextH || fs <= 28) break;
      fs -= 2;
    }
    var maxLines = Math.max(1, Math.floor(maxTextH / lh));
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = lines[maxLines - 1].replace(/[\s.,;:!?]+$/, "") + "\u2026";
    }

    var y = areaTop + Math.max(0, (areaBottom - areaTop - (lines.length * lh + authorH)) / 2);
    ctx.textBaseline = "top";
    ctx.fillStyle = c.ink;
    lines.forEach(function (ln) { ctx.fillText(ln, M, y); y += lh; });

    /* Separador, autor y fuente */
    y += 28;
    ctx.fillStyle = c.soft;
    ctx.globalAlpha = 0.45;
    ctx.font = "500 34px Fraunces, Georgia, serif";
    ctx.fillText("\u00B7  \u00B7  \u00B7", M, y);
    ctx.globalAlpha = 1;
    y += 56;
    ctx.fillStyle = c.ink;
    ctx.font = "600 40px Fraunces, Georgia, serif";
    ctx.fillText(e.authorName, M, y, maxW);
    y += 52;
    var sub = [e.title, e.source].filter(Boolean).join(" \u00B7 ");
    if (sub) {
      ctx.fillStyle = c.soft;
      ctx.font = '400 30px "Instrument Sans", system-ui, sans-serif';
      ctx.fillText(sub, M, y, maxW);
    }

    /* Marca */
    ctx.textBaseline = "alphabetic";
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = c.soft;
    ctx.font = "600 34px Fraunces, Georgia, serif";
    ctx.fillText("Verba", M, H - M + 10);
    ctx.globalAlpha = 1;
    return cv;
  }

  function updateSharePreview() {
    var s = S.share, e = s && entryById(s.id);
    if (!e) return;
    var seq = ++s.seq;
    ensureFonts().then(function () {
      drawShareCard(e, s.style, s.format).toBlob(function (blob) {
        if (!blob || S.share !== s || seq !== s.seq) return;   // llegó tarde o se cerró el panel
        if (s.url) URL.revokeObjectURL(s.url);
        s.blob = blob;
        s.url = URL.createObjectURL(blob);
        var img = $("#share-img");
        if (img) img.src = s.url;
      }, "image/png");
    });
  }

  function sharePanelHtml() {
    var s = S.share;
    var styles = Object.keys(SHARE_COLORS).map(function (k) { return [k, SHARE_COLORS[k].name]; });
    return '<div class="stack">' +
      '<div class="share-preview"><img id="share-img" alt="Vista previa de la imagen"' + (s.url ? ' src="' + s.url + '"' : "") + "></div>" +
      '<div class="chips nowrap-scroll" role="group" aria-label="Estilo">' + chipsHtml(styles, s.style, "shareStyle") + "</div>" +
      '<div class="chips" role="group" aria-label="Formato">' + chipsHtml(FORMATS, s.format, "shareFormat") + "</div>" +
      '<button class="btn btn--primary" data-act="shareDo">Compartir</button>' +
      '<button class="btn" data-act="shareSave">Descargar imagen</button></div>';
  }

  var FORMS = {
    entry: function (form, fd) {
      var text = val(fd, "text");
      var visibility = val(fd, "visibility") === "public" ? "public" : "private";
      var daily = fd.get("daily") === "on";
      if (!text) { toast("Escribe el texto primero"); return; }
      if (daily) {
        var issue = dailyIssue(text, visibility);
        if (issue) { toast(issue); return; }
      }

      var id = form.dataset.id;
      var old = id ? ST.entries().filter(function (x) { return x.id === id; })[0] : null;
      var fields = {
        kind: val(fd, "kind"), title: val(fd, "title"), text: text,
        authorName: val(fd, "authorName") || "Tú", source: val(fd, "source"), tags: val(fd, "tags"),
        visibility: visibility, dailyCandidate: daily,
        dailyStatus: daily ? (old && old.dailyStatus === "featured" ? "featured" : "candidate") : "none"
      };

      var saved = id ? ST.updateEntry(id, fields) : ST.addEntry(fields);
      if (!saved) { toast("No se pudo guardar el escrito"); return; }
      ST.setSignature(fields.authorName);
      closePanel();
      toast(id ? "Cambios guardados" : daily ? "Guardado. Ya entra en la rotación de Hoy" : visibility === "public" ? "Publicado en Comunidad" : "Guardado en tu biblioteca");
    },

    comment: function (form, fd) {
      var text = val(fd, "text");
      if (!text) { toast("Escribe el comentario primero"); return; }
      var c = ST.addComment({
        targetType: form.dataset.type, targetId: form.dataset.target,
        parentId: form.dataset.parent || null, authorName: ST.signature(), text: text
      });
      if (!c) { toast("No se pudo publicar el comentario"); return; }
      S.replyTo = null;
      refresh();
      toast("Comentario publicado");
    },

    topic: function (form, fd) {
      var title = val(fd, "title");
      if (!title) { toast("Escribe el tema primero"); return; }
      var t = ST.addTopic({
        title: title, prompt: val(fd, "prompt"), tags: val(fd, "tags"),
        authorName: ST.signature(), visibility: "public", entryIds: []
      });
      if (!t) { toast("No se pudo crear el tema"); return; }
      S.topicId = t.id;
      closePanel();
      setView("tertulia");
      toast("Tema abierto");
    },
    profile: function (form, fd) {
      var handle = ST.normalizeHandle(val(fd, "handle"));
      if (!ST.isValidHandle(handle)) { toast("El identificador necesita al menos 3 caracteres"); form.elements.handle.focus(); return; }
      if (!ST.setProfile({ signature: val(fd, "signature"), handle: handle, bio: val(fd, "bio"), location: val(fd, "location") })) { toast("No se pudo guardar el perfil"); return; }
      renderSettings();
      var b = $("#btn-profile");
      if (b) {
        b.textContent = "Guardado ✓";
        setTimeout(function () { var x = $("#btn-profile"); if (x) x.textContent = "Guardar perfil"; }, 1800);
      }
      toast("Perfil guardado");
    },

    reset: function (form, fd) {
      if (val(fd, "word").toUpperCase() !== RESET_WORD) { toast("Escribe " + RESET_WORD + " para confirmar"); return; }
      ST.resetLocal({ profile: fd.get("profile") === "on" });
      S.off = 0; S.topicId = null; S.replyTo = null; S.lib = "saved";
      applyTheme(ST.theme());
      applyReading();
      closePanel();
      toast("Datos locales restablecidos");
    }
  };

  /* ---------- Acciones (data-act) ---------- */

  function downloadBackup() {
    var blob = new Blob([ST.exportJSON()], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "verba-respaldo-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    ST.markBackup();
    toast("Respaldo exportado");
    if (S.view === "settings" && !S.panel) renderSettings();   // no re-renderizar con el panel abierto: borraría lo escrito
  }

  var ACT = {
    setTheme: function (theme) {
      applyTheme(theme);
      refresh();
      toast("Tema actualizado");
    },
    prev: function () { S.off--; renderToday(); },
    next: function () { S.off++; renderToday(); },
    save: function (id) { ST.toggleSaved(id); refresh(); },
    copy: function (id) { var e = entryById(id); if (e) copyText(e.text + "\n— " + sig(e)); },
    comments: function (id) { openPanel(function () { return commentsPanel(id); }); },
    propose: function () { openEntryForm(null, { visibility: "public", daily: true }); },
    newEntry: function () { openEntryForm(null, { visibility: ST.prefs().defaultVisibility }); },
    setPref: function (id) {
      var p = String(id).split(":"), o = {};
      o[p[0]] = p[1];
      ST.setPrefs(o);
      applyReading();
      if (p[0] === "dailyFreq") { S.off = 0; toast("Hoy cambiará " + p[1] + (p[1] === "1" ? " vez" : " veces") + " al día"); }
      refresh();
    },
    shareImage: function (id) {
      S.share = { id: id, style: ST.theme(), format: "square", seq: 0, url: "", blob: null };
      openPanel(function () { return { title: "Compartir como imagen", html: sharePanelHtml() }; });
      updateSharePreview();
    },
    shareStyle: function (id) { if (!S.share) return; S.share.style = id; showPanel(false); updateSharePreview(); },
    shareFormat: function (id) { if (!S.share) return; S.share.format = id; showPanel(false); updateSharePreview(); },
    shareSave: function () {
      var s = S.share;
      if (!s || !s.url) { toast("La imagen aún se está preparando"); return; }
      var a = document.createElement("a");
      a.href = s.url;
      a.download = "verba-" + new Date().toISOString().slice(0, 10) + ".png";
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast("Imagen guardada");
    },
    shareDo: function () {
      var s = S.share;
      if (!s || !s.blob) { toast("La imagen aún se está preparando"); return; }
      var file = new File([s.blob], "verba.png", { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: "Verba" }).catch(function (err) {
          if (err && err.name !== "AbortError") toast("No se pudo compartir");
        });
      } else {
        ACT.shareSave();
      }
    },
    account: function () { toast("La sincronización llega en la Etapa 2. Mientras tanto, tu respaldo .json protege tus datos."); },
    unblock: function (id) { ST.unblock(id); refresh(); toast("Quitado de la lista"); },
    resetData: function () { openPanel(function () { return { title: "Restablecer datos locales", html: resetPanelHtml() }; }); },
    publish: function () { openEntryForm(null, { visibility: "public" }); },
    edit: function (id) {
      var e = ST.entries().filter(function (x) { return x.id === id; })[0];
      if (e) openEntryForm(e);
    },
    del: function (id) {
      if (!confirm("¿Eliminar este escrito? También se borrarán sus comentarios.")) return;
      ST.deleteEntry(id);
      refresh();
      toast("Eliminado");
    },
    close: closePanel,
    reply: function (id) { S.replyTo = S.replyTo === id ? null : id; refresh(); },
    delComment: function (id) {
      if (!confirm("¿Eliminar este comentario y sus respuestas?")) return;
      ST.deleteComment(id);
      refresh();
    },
    filter: function (id) { S.filter = id; renderCommunity(); },
    lib: function (id) { S.lib = id; renderLibrary(); },
    pickTopic: function (id) { S.topicId = id; S.replyTo = null; renderTertulia(); $(".views").scrollTop = 0; },
    randomTopic: function () {
      var open = allTopics().filter(function (t) { return t.status === "open" && t.id !== S.topicId; });
      if (!open.length) { toast("No hay otros temas abiertos. Añade uno nuevo."); return; }
      ACT.pickTopic(open[Math.floor(Math.random() * open.length)].id);
    },
    newTopic: function () { openPanel(function () { return { title: "Nuevo tema", html: topicFormHtml() }; }); },
    export: downloadBackup,
    import: function () { $("#importFile").click(); }
  };

  /* ---------- Eventos ---------- */

  document.addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-act]");
    if (b && ACT[b.dataset.act]) ACT[b.dataset.act](b.dataset.id, b);
  });

  document.addEventListener("submit", function (ev) {
    var f = ev.target.closest("form[data-form]");
    if (!f) return;
    ev.preventDefault();
    FORMS[f.dataset.form](f, new FormData(f));
  });

    document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (t.name === "visibility" && t.form) syncEntryForm(t.form);
    if (t.dataset && t.dataset.pref) {
      var o = {};
      o[t.dataset.pref] = t.checked;
      ST.setPrivacy(o);
      toast("Preferencia guardada");
    }
  });

  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (t.id === "search") { S.query = t.value; renderFeed(); }
    else if (t.id === "inp-bio") { $("#bio-count").textContent = t.value.length + "/" + ST.LIMITS.bio; }
    else if (t.id === "inp-handle") {
      var n = ST.normalizeHandle(t.value);
      if (n !== t.value) t.value = n;
      syncProfilePreview();
    }
    else if (t.id === "inp-signature") syncProfilePreview();
    else if (t.id === "r-word") $("#r-go").disabled = t.value.trim().toUpperCase() !== RESET_WORD;
  });

  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape" && S.panel) closePanel();
  });

  $(".tabs").addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-view]");
    if (b) setView(b.dataset.view);
  });

  $(".tabs").addEventListener("keydown", function (ev) {
    if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
    var i = VIEWS.indexOf(S.view) + (ev.key === "ArrowRight" ? 1 : -1);
    var next = VIEWS[(i + VIEWS.length) % VIEWS.length];
    setView(next);
    $("#tab-" + next).focus();
  });

  $("#importFile").addEventListener("change", function (ev) {
    var input = ev.target, file = input.files && input.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast("El archivo es demasiado grande"); input.value = ""; return; }
    file.text().then(function (txt) {
      try {
        var r = ST.importBackup(txt);
        toast("Importado: " + r.entries + " escritos, " + r.comments + " comentarios, " + r.topics + " temas, " + r.saved + " guardados");
      } catch (err) {
        toast(err.message);
      }
      refresh();
    }, function () { toast("No se pudo leer el archivo"); }).then(function () { input.value = ""; });

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && S.view === "today" && S.off === 0 && !S.panel) renderToday();
  });
  });

  /* ---------- Inicio ---------- */

  ST.onError(function () { toast("No se pudo guardar en este dispositivo"); });
  ST.init(D);
  document.documentElement.setAttribute("data-theme" , ST.theme());
  applyReading();
  setView("today");

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }
})();
