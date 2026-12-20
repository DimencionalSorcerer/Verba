/* ==========================================================================
   Verba · views.js
   Lógica de lectura diaria, clasificación, plantillas HTML y renderizado de las
   vistas (Hoy, Explorar, Tertulia, Biblioteca, Perfil y Ajustes) + formularios. Depende de data.js, storage.js, richtext.js, policy.js
   y editor.js; inicializado por app.js vía Verba.views.init().
   ========================================================================== */
(function (root) {
  "use strict";

  var V = (root.Verba = root.Verba || {});
  var C = null;
  var RT = V.richtext, P = V.policy, E = V.editor;

  /* En false, la app arranca solo con el catálogo y lo que crea la persona. */
  var USE_MOCK = true;
  var FORM_TAGS = 5;
  var DAILY_MIN = 10, DAILY_MAX = 600;
  var RESET_WORD = "BORRAR";

  var C_ORDERS = [["foryou", "Para ti"], ["recent", "Más recientes"], ["featured", "Destacados"], ["popular", "Más populares"], ["commented", "Más comentados"], ["saved", "Más guardados"]];
  var LENS = [["short", "Cortos"], ["medium", "Medianos"], ["long", "Largos"]];
  var T_ORDERS = [["recent", "Recientes"], ["active", "Activas"], ["commented", "Más comentadas"], ["popular", "Más populares"], ["unresolved", "Sin resolver"]];
  var T_FLAGS = [["questions", "Con preguntas"], ["debates", "Debates abiertos"], ["busy", "Mayor participación"], ["noreply", "Sin respuestas"]];

  var LOCATIONS = ["", "República Dominicana", "Argentina", "Bolivia", "Chile", "Colombia", "Costa Rica", "Cuba", "Ecuador", "El Salvador", "España", "Estados Unidos", "Guatemala", "Honduras", "México", "Nicaragua", "Panamá", "Paraguay", "Perú", "Puerto Rico", "Uruguay", "Venezuela", "Otro país"];
  var THEMES = [
    ["dark", "Nocturno", ["#0c0a14", "#161224", "#b9a7f0"]],
    ["oled", "OLED", ["#000000", "#080c10", "#8fc4b8"]],
    ["sepia", "Papel cálido", ["#e9e1d2", "#f5efe4", "#2e6f65"]],
    ["amber", "Ámbar", ["#0d0905", "#1a130c", "#e0a94e"]],
    ["forest", "Bosque", ["#060d0a", "#0f1b16", "#d9d2b6"]],
    ["ink", "Tinta", ["#dfe3e8", "#eef0f3", "#2c4a7c"]]
  ];
  var FONT_OPTS = [["compact", "Compacto"], ["standard", "Estándar"], ["wide", "Amplio"]];
  var VIS_OPTS = [["public", "Público"], ["private", "Privado / Borrador"]];
  var FREQ_OPTS = [["1", "1 vez al día"], ["2", "2 veces al día"], ["3", "3 veces al día"]];
  var FREQ_HINT = {
    1: "Cambia a medianoche.",
    2: "Cambia a medianoche y a mediodía.",
    3: "Cambia a medianoche, a las 8:00 a. m. y a las 4:00 p. m."
  };

  var uid = 0;

  function cFresh() { return { order: "foryou", type: "", genre: "", len: "", themes: [], tags: [], q: "", open: false, held: null, last: [] }; }
  function tFresh() { return { order: "recent", type: "", themes: [], flags: [], q: "", open: false }; }

  /* ---------- Utilidades de dominio y acceso a datos ---------- */

  function mock(list) { return USE_MOCK ? list : []; }
  function allEntries() { return C.D.CATALOG.concat(mock(C.D.MOCK.entries), C.ST.entries()); }
  function allComments() { return mock(C.D.MOCK.comments).concat(C.ST.comments()); }
  function allTopics() { return mock(C.D.MOCK.topics).concat(C.ST.topics()); }

  function entryMap() {
    var map = {};
    allEntries().forEach(function (e) { map[e.id] = e; });
    return map;
  }

  function commentCountsMap() {
    var map = {};
    allComments().forEach(function (c) {
      var k = c.targetType + ":" + c.targetId;
      map[k] = (map[k] || 0) + 1;
    });
    return map;
  }

  function entryById(id) { return allEntries().filter(function (e) { return e.id === id; })[0]; }
  function topicById(id) { return allTopics().filter(function (t) { return t.id === id; })[0]; }

  function commentsFor(type, id) {
    return allComments()
      .filter(function (c) { return c.targetType === type && c.targetId === id; })
      .sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : 1; });
  }

  function newestFirst(a, b) { return a.createdAt < b.createdAt ? 1 : -1; }
  function sig(e) { return e.authorName + (e.source ? ", " + e.source : ""); }

  function userName(id) {
    if (id === C.D.LOCAL_USER_ID) return "Tú";
    var u = C.D.MOCK.users.filter(function (x) { return x.id === id; })[0];
    return u ? u.name : "";
  }

  function sharedBy(e) {
    if (e.publishedBy === C.D.CATALOG_PUBLISHER) return "";
    var who = userName(e.publishedBy);
    return who && who !== e.authorName ? "Compartido por " + who : "";
  }

  function initials(name) {
    var p = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!p.length) return "T";
    return (p[0].charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : "")).toUpperCase();
  }

  function dayNumber() {
    var n = new Date();
    return Math.floor(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / 864e5);
  }

  function fmtDate(iso) { return new Date(iso).toLocaleDateString("es-DO", { day: "numeric", month: "short" }); }
  function fontSize(n) { return n < 50 ? 30 : n < 90 ? 26 : n < 140 ? 23 : n < 200 ? 20 : 17; }

  function ago(iso) {
    var m = Math.floor((Date.now() - Date.parse(iso)) / 6e4);
    if (m < 1) return "ahora";
    if (m < 60) return "hace " + m + " min";
    if (m < 1440) return "hace " + Math.floor(m / 60) + " h";
    if (m < 10080) return "hace " + Math.floor(m / 1440) + " d";
    return fmtDate(iso);
  }

  function labelOf(pairs, key) { for (var i = 0; i < pairs.length; i++) if (pairs[i][0] === key) return pairs[i][1]; return key; }
  function typeOf(e) { return e.type || C.D.LEGACY_TYPE[e.kind] || "reflexion"; }
  function lenOf(e) { var n = e.text.length; return n <= C.D.LEN_BOUNDS.short ? "short" : n <= C.D.LEN_BOUNDS.medium ? "medium" : "long"; }
  function likesOf(e) { return (e.likeCount || 0) + (C.ST.isLiked(e.id) ? 1 : 0); }
  function savesOf(e) { return (e.savedCount || 0) + (C.ST.isSaved(e.id) ? 1 : 0); }
  function popularity(e, counts) {
    var cCount = counts ? (counts["entry:" + e.id] || 0) : commentsFor("entry", e.id).length;
    return likesOf(e) + savesOf(e) + cCount;
  }
  function bump(map, k) { map[k] = (map[k] || 0) + 1; }
  function withCount(label, n) { return label + (n ? " · " + n : ""); }

  /* ---------- Lectura diaria ("Hoy") ---------- */

  function dailyPool() {
    var LOCAL = C.D.LOCAL_USER_ID;
    return allEntries()
      .filter(function (e) { return e.publishedBy !== LOCAL || C.ST.privacy().dailyEligible; })
      .filter(function (e) { return e.visibility === "public" && e.dailyCandidate && e.dailyStatus !== "none"; })
      .sort(function (a, b) { return C.hash(a.id) - C.hash(b.id); });
  }

  function slotNumber() {
    var n = C.ST.prefs().dailyFreq;
    return dayNumber() * n + Math.floor(new Date().getHours() / (24 / n));
  }

  function nextChangeLabel() {
    var step = 24 / C.ST.prefs().dailyFreq, now = new Date();
    var next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), (Math.floor(now.getHours() / step) + 1) * step);
    return next.getDate() !== now.getDate()
      ? "Próxima lectura a medianoche"
      : "Próxima lectura a las " + next.toLocaleTimeString("es-DO", { hour: "numeric", minute: "2-digit" });
  }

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

  function currentDaily() {
    var pool = dailyPool(), n = pool.length;
    var slot = slotNumber() + C.S.off;
    var cycle = Math.floor(slot / n);
    var order = spreadAuthors(pool.slice().sort(function (a, b) {
      return C.hash(a.id + ":" + cycle) - C.hash(b.id + ":" + cycle);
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

  /* Cuerpo de un texto: enriquecido si hay documento válido; si no, el texto plano de siempre. */
  function bodyHtml(cls, text, doc, profile, attrs) {
    var h = doc ? RT.render(doc, profile) : "";
    return h ? '<div class="' + cls + ' rt"' + (attrs || "") + ">" + h + "</div>"
             : '<p class="' + cls + '"' + (attrs || "") + ">" + C.esc(text) + "</p>";
  }

  /* ---------- Estado de edición (policy.js) ---------- */

  function editableNow(kind, item) { return C.ST.statusOf(kind, item).state !== "locked"; }

  function clockLabel(ms) {
    return new Date(ms).toLocaleTimeString("es-DO", { hour: "numeric", minute: "2-digit" });
  }

  /* Texto del estado de edición de un elemento propio. verbose = frase completa para el formulario. */
  function editText(kind, id, verbose) {
    var st = C.ST.editStatus(kind, id);
    if (!st) return { state: "locked", text: "" };
    if (st.state === "draft") {
      return { state: "draft", text: verbose ? "Borrador privado: sin límite de tiempo. Al publicarlo tendrás " + P.formatRemaining(P.WINDOWS.entry) + " para editarlo." : "" };
    }
    if (st.state === "locked") {
      return { state: "locked", text: verbose ? "El plazo de edición terminó: ahora es de solo lectura. Si necesitas el texto, cópialo antes de salir." : "Solo lectura" };
    }
    if (!verbose) return { state: "open", text: P.label(st) };
    if (st.until == null) return { state: "open", text: "Editable." };
    var when = st.legacy
      ? "Es anterior al editor: puedes editarlo hasta el " + new Date(st.until).toLocaleDateString("es-DO", { day: "numeric", month: "long" }) + " (quedan " + P.formatRemaining(st.remaining) + "). Después será de solo lectura."
      : "Puedes editarlo hasta las " + clockLabel(st.until) + " (quedan " + P.formatRemaining(st.remaining) + "). Después será de solo lectura.";
    return { state: "open", text: when };
  }

  function statLine(kind, id, verbose, cls) {
    var t = editText(kind, id, verbose);
    if (!t.text) return "";
    return '<p class="' + (cls || "edit-status") + '" data-editstat data-kind="' + kind + '" data-id="' + C.esc(id) + '" data-state="' + t.state + '"' + (verbose ? ' data-verbose="1"' : "") + ">" + C.esc(t.text) + "</p>";
  }

  /* Insignias de plazo y "editado" para contenido propio ya publicado. */
  function editBadges(kind, item, own) {
    if (!own) return "";
    var st = C.ST.statusOf(kind, item);
    if (st.state === "draft") return "";
    var t = editText(kind, item.id, false);
    return '<span class="badge badge--quiet" data-editstat data-kind="' + kind + '" data-id="' + C.esc(item.id) + '" data-state="' + t.state + '">' + C.esc(t.text) + "</span>" +
      (item.editedAt ? '<span class="badge badge--quiet" title="' + C.esc("Editado " + fmtDate(item.editedAt)) + '">Editado</span>' : "");
  }

  function actBtn(act, id, label, extra) {
    return '<button class="btn btn--text' + (extra || "") + '" data-act="' + act + '" data-id="' + C.esc(id) + '">' + label + "</button>";
  }

  function statusBadges(e) {
    var out = "";
    if (e.visibility === "private") out += '<span class="badge badge--quiet">Privado</span>';
    if (e.dailyStatus === "featured") out += '<span class="badge">Destacada del día</span>';
    else if (e.dailyStatus === "candidate" && e.publishedBy !== C.D.CATALOG_PUBLISHER) out += '<span class="badge badge--quiet">Candidata a Hoy</span>';
    return out;
  }

  function likeBtn(e) {
    var on = C.ST.isLiked(e.id);
    return '<button class="btn btn--text' + (on ? " btn--liked" : "") + '" data-act="like" data-id="' + C.esc(e.id) + '" aria-pressed="' + on + '" aria-label="Me gusta">' + (on ? "♥ " : "♡ ") + likesOf(e) + "</button>";
  }

  function entryCard(e, opts, counts) {
    opts = opts || {};
    var esc = C.esc, D = C.D, ST = C.ST;
    var saved = ST.isSaved(e.id);
    var n = counts ? (counts["entry:" + e.id] || 0) : commentsFor("entry", e.id).length;
    var count = savesOf(e);
    var own = ST.hasEntry(e.id);
    var canEdit = own && editableNow("entry", e);
    var cls = (e.genres || []).map(function (g) { return labelOf(D.GENRES, g); }).concat((e.themes || []).map(function (t) { return labelOf(D.LIT_THEMES, t); }));
    var clsHtml = cls.length ? '<p class="post__class">' + esc(cls.join(" · ")) + "</p>" : "";
    var tagsHtml = (e.tags || []).length ? '<div class="post__tags tags">' + e.tags.map(function (t) { return '<span class="tag">#' + esc(t) + "</span>"; }).join("") + "</div>" : "";
    var metaParts = cls.concat((e.tags || []).map(function (t) { return "#" + t; }));
    var metaHtml = metaParts.length ? '<p class="post__class">' + esc(metaParts.join(" · ")) + "</p>" : "";
    var typeBadge = '<span class="badge badge--quiet">' + esc(labelOf(D.WRITING_TYPES, typeOf(e))) + "</span>";
    var title = e.title ? '<h3 class="post__title">' + esc(e.title) + "</h3>" : "";

    if (opts.feed) {
      var more = e.text.length > 260 || e.text.split("\n").length > 5;
      return '<article class="post post--feed surface">' +
        '<div class="post__head"><span class="post__author"><b>' + esc(e.authorName) + '</b><span class="muted"> · ' + esc(fmtDate(e.createdAt)) + "</span></span>" +
          "<span>" + (e.dailyStatus === "featured" ? '<span class="badge">Destacado</span> ' : "") + editBadges("entry", e, own) + typeBadge + "</span></div>" +
        title +
        bodyHtml("post__text post__text--clamp", e.text, e.doc, "escritos") +
        (more ? actBtn("comments", e.id, "Leer completo") : "") +
        metaHtml +
        '<div class="post__foot post__foot--feed">' + likeBtn(e) +
          actBtn("comments", e.id, withCount("Comentarios", n)) +
          actBtn("save", e.id, withCount(saved ? "Guardado" : "Guardar", count)) +
          (own ? (canEdit ? actBtn("edit", e.id, "Editar") : "") + actBtn("del", e.id, "Eliminar", " btn--danger") : "") +
        "</div></article>";
    }

    var by = [sig(e), sharedBy(e)].filter(Boolean).join(" · ");
    var foot = "";
    if (!opts.bare) {
      foot = '<div class="post__foot">' +
        actBtn("save", e.id, (saved ? "♥ Guardada" : "♡ Guardar") + (count ? " · " + count : "")) +
        actBtn("copy", e.id, "Copiar") +
        actBtn("shareImage", e.id, "Imagen") +
        actBtn("comments", e.id, "Comentarios (" + n + ")");
      if (own) foot += (canEdit ? actBtn("edit", e.id, "Editar") : "") + actBtn("del", e.id, "Eliminar", " btn--danger");
      foot += "</div>";
    }

    return '<article class="post surface">' +
      '<div class="post__head">' + typeBadge + "<span>" + editBadges("entry", e, own) + statusBadges(e) + "</span></div>" +
      title +
      bodyHtml("post__text", e.text, e.doc, "escritos") +
      '<div class="orn" aria-hidden="true"></div>' +
      '<p class="post__by">' + esc(by) + "</p>" +
      metaHtml + foot + "</article>";
  }

  function chipsHtml(items, active, act) {
    return items.map(function (it) {
      return '<button class="chip" data-act="' + act + '" data-id="' + it[0] + '" aria-pressed="' + (it[0] === active) + '">' + C.esc(it[1]) + "</button>";
    }).join("");
  }

  function commentDraftKey(type, targetId, parentId) {
    return (type || "") + ":" + (targetId || "") + ":" + (parentId || "");
  }

  /* Formulario de comentario/respuesta: usa el editor reducido (perfil "tertulia"). */
  function commentForm(type, targetId, parentId, placeholder) {
    var id = "cm-" + (++uid), key = commentDraftKey(type, targetId, parentId);
    var draft = C.S.commentDrafts[key] || "";
    var doc = draft ? RT.parseDraft(draft, "tertulia", C.ST.LIMITS.comment) : null;
    return '<form class="reply-form" data-form="comment" data-type="' + type + '" data-target="' + C.esc(targetId) + '" data-parent="' + C.esc(parentId || "") + '">' +
      '<label class="sr-only" id="' + id + '-l" for="' + id + '">' + C.esc(placeholder) + "</label>" +
      E.hostHtml({ kind: "comment", profile: "tertulia", id: id, labelId: id + "-l", name: "text", max: C.ST.LIMITS.comment, doc: doc, placeholder: placeholder, draftKey: key, required: true, compact: true }) +
      '<button class="btn btn--sm" type="submit">Enviar</button></form>';
  }

  /* Edición de un comentario propio dentro de su plazo. */
  function commentEditForm(c) {
    var id = "ce-" + (++uid);
    return '<form class="reply-form reply-form--edit" data-form="commentEdit" data-id="' + C.esc(c.id) + '">' +
      '<label class="sr-only" id="' + id + '-l" for="' + id + '">Editar comentario</label>' +
      E.hostHtml({ kind: "comment", profile: "tertulia", id: id, labelId: id + "-l", name: "text", max: C.ST.LIMITS.comment, doc: c.doc, text: c.text, placeholder: "Editar comentario", required: true, compact: true }) +
      '<div class="reply-form__side"><button class="btn btn--sm btn--on" type="submit">Guardar</button>' +
      '<button class="btn btn--sm" type="button" data-act="cancelEditComment" data-id="' + C.esc(c.id) + '">Cancelar</button></div>' +
      statLine("comment", c.id, true, "edit-status reply-form__status") + "</form>";
  }

  function threadHtml(type, targetId, closed) {
    var all = commentsFor(type, targetId), ids = {}, LOCAL = C.D.LOCAL_USER_ID;
    var localComments = C.ST.comments();
    all.forEach(function (c) { ids[c.id] = true; });
    var roots = all.filter(function (c) { return !c.parentId || !ids[c.parentId]; });

    function item(c, isReply) {
      var foot = "", mine = c.publishedBy === LOCAL && localComments.some(function (x) { return x.id === c.id; });
      if (!isReply && !closed) foot += actBtn("reply", c.id, "Responder");
      if (mine && editableNow("comment", c)) foot += actBtn("editComment", c.id, "Editar");
      if (mine) foot += actBtn("delComment", c.id, "Eliminar", " btn--danger");
      var kids = isReply ? "" : all.filter(function (k) { return k.parentId === c.id; }).map(function (k) { return item(k, true); }).join("");
      return '<div class="comment' + (isReply ? " comment--reply" : "") + '">' +
        '<div class="comment__meta"><b>' + C.esc(c.authorName) + "</b> · " + C.esc(fmtDate(c.createdAt)) + (c.editedAt ? " · editado" : "") + (mine ? " " + editBadges("comment", c, true) : "") + "</div>" +
        bodyHtml("comment__text", c.text, c.doc, "tertulia", " data-comment-body") +
        (foot ? '<div class="comment__foot">' + foot + "</div>" : "") +
        (!isReply && C.S.replyTo === c.id ? commentForm(type, targetId, c.id, "Tu respuesta") : "") +
        kids + "</div>";
    }

    var list = roots.length ? roots.map(function (c) { return item(c, false); }).join("") : '<p class="empty">Aún no hay comentarios. Sé la primera persona en opinar.</p>';
    return '<div class="thread">' + list + "</div>" +
      (closed ? '<p class="muted">' + C.esc(typeof closed === "string" ? closed : "Este tema está cerrado.") + "</p>" : commentForm(type, targetId, null, "Escribe un comentario"));
  }

  /* ---------- Vista: Hoy ---------- */

  function greetingHtml() {
    var h = new Date().getHours();
    var p = h >= 5 && h < 12 ? "Buenos días" : h >= 12 && h < 19 ? "Buenas tardes" : "Buenas noches";
    var n = C.ST.signature().trim();
    var first = n !== "Tú" && n.split(/\s+/).length === 1 ? n : "";
    var d = new Date().toLocaleDateString("es-DO", { weekday: "long", day: "numeric", month: "long" });
    return '<div class="greeting"><h2 class="greeting__title">' + p + (first ? ", " + C.esc(first) : "") + "</h2>" +
      '<p class="muted">' + C.esc(d.charAt(0).toUpperCase() + d.slice(1)) + "</p></div>";
  }

  /* ---- Hoy: procedencia, extracto, iconos y mascota ---- */

  var EXCERPT_MAX = 280;   // caracteres visibles antes de recortar

  /* Procedencia de una lectura. Si el dato opcional "origin" falta, se deriva de quién la publicó. */
  function originOf(e) {
    return e.origin === "classic" || e.origin === "community" ? e.origin
      : e.publishedBy === C.D.CATALOG_PUBLISHER ? "classic" : "community";
  }

  /* Insignia de los escritos de la comunidad. Una distinción ("honor") solo se muestra si existe en el dato. */
  function originBadge(e) {
    if (originOf(e) !== "community") return "";
    var label = e.honor || (e.dailyStatus === "featured" ? "Voz destacada" : "Voz de la comunidad");
    return '<span class="rcard__badge">' + C.esc(label) + "</span>";
  }

  /* Recorta por estrofa, luego por verso y, si no hay otra, por palabra; sin signos huérfanos. */
  function excerpt(text) {
    text = String(text);
    if (text.length <= EXCERPT_MAX) return { text: text, cut: false };
    var head = text.slice(0, EXCERPT_MAX + 1), floor = EXCERPT_MAX * 0.4, at = -1, m, re = /\n[ \t]*\n/g;
    while ((m = re.exec(head))) { if (m.index <= EXCERPT_MAX) at = m.index; }
    if (at < floor) at = head.lastIndexOf("\n", EXCERPT_MAX);
    if (at < floor) at = head.slice(0, EXCERPT_MAX + 1).search(/\s\S*$/);
    if (at < 1) at = EXCERPT_MAX;
    var out = head.slice(0, at).replace(/[\s,;:.\-\u2013\u2014(\[\u00BF\u00A1"\u201C\u00AB'\u2018]+$/, "");
    if (!out) out = head.slice(0, EXCERPT_MAX).replace(/\s+$/, "");
    return { text: out + "\u2026", cut: true };
  }

  var ICONS = {
    heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
    comment: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    share: '<path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path d="m16 6-4-4-4 4"/><path d="M12 2v13"/>',
    gear: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    prev: '<path d="m15 18-6-6 6-6"/>',
    next: '<path d="m9 18 6-6-6-6"/>'
  };
  function icon(name) { return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + ICONS[name] + "</svg>"; }

  function actIcon(act, id, name, label, extra, count) {
    return '<button class="iact' + (extra || "") + '" data-act="' + act + '" data-id="' + C.esc(id) + '" aria-label="' + C.esc(label) + '" title="' + C.esc(label) + '">' +
      icon(name) + (count == null ? "" : '<span class="iact__n">' + count + "</span>") + "</button>";
  }

  function renderToday() {
    var e = currentDaily(), esc = C.esc;
    var saved = C.ST.isSaved(e.id);
    var n = commentsFor("entry", e.id).length;
    var ex = excerpt(e.text);
    var origin = originOf(e);
    var sub = [e.title, e.source, sharedBy(e)].filter(Boolean).join(" \u00B7 ");
    var slide = C.S.slide || "";
    C.S.slide = "";

    C.$("#view-today").innerHTML =
      '<div class="today">' +
        (C.S.off === 0 ? greetingHtml() : '<div class="greeting"><h2 class="greeting__title">Navegando</h2><p class="muted">Desliza para seguir leyendo.</p></div>') +
        '<div class="today__stage">' +
          '<button class="edge edge--prev" data-act="prev" aria-label="Lectura anterior">' + icon("prev") + "</button>" +
          '<article class="rcard rcard--' + origin + '" data-swipe aria-label="Lectura de hoy">' +
            '<div class="rcard__top"><div class="rcard__tags"><span class="rcard__cat">' + esc(C.D.KINDS[e.kind]) + "</span>" + originBadge(e) + "</div>" +
              actIcon("shareImage", e.id, "share", "Compartir como imagen", " iact--quiet") + "</div>" +
            '<div class="today__body' + (slide ? " today__body--" + slide : "") + '"><blockquote class="quote" style="font-size:calc(' + fontSize(ex.text.length) + 'px * var(--read-scale, 1))">' + esc(ex.text) + "</blockquote></div>" +
            '<div class="orn" aria-hidden="true"></div>' +
            (ex.cut ? '<button class="more-link" data-act="comments" data-id="' + esc(e.id) + '">Leer obra completa \u2192</button>' : "") +
            '<div class="byline"><b>' + esc(e.authorName) + "</b>" + (sub ? "<span>" + esc(sub) + "</span>" : "") + "</div>" +
            '<div class="rcard__actions">' +
              '<button class="iact" data-act="save" data-id="' + esc(e.id) + '" aria-pressed="' + saved + '" aria-label="' + (saved ? "Quitar de guardados" : "Guardar") + '" title="' + (saved ? "Quitar de guardados" : "Guardar") + '">' + icon("heart") + "</button>" +
              actIcon("comments", e.id, "comment", "Comentarios: " + n, "", n) +
              actIcon("copy", e.id, "copy", "Copiar texto") +
            "</div>" +
          "</article>" +
          '<button class="edge edge--next" data-act="next" aria-label="Lectura siguiente">' + icon("next") + "</button>" +
        "</div>" +
        (C.S.off === 0 ? '<p class="today__next">' + esc(nextChangeLabel()) + "</p>" : "") +
      "</div>";
  }

  /* ---------- Filtros compartidos (Comunidad y Tertulia) ---------- */

  function sortBy(list, fn) {
    return list.map(function (x) { return [x, fn(x)]; }).sort(function (a, b) {
      return b[1] - a[1] || (a[0].createdAt < b[0].createdAt ? 1 : -1);
    }).map(function (x) { return x[0]; });
  }

  function setFilter(F, id) {
    var i = id.indexOf(":"), k = id.slice(0, i), v = id.slice(i + 1);
    if (k === "q") F.q = "";
    else if (Array.isArray(F[k])) { var j = F[k].indexOf(v); if (j > -1) F[k].splice(j, 1); else F[k].push(v); }
    else F[k] = k !== "order" && F[k] === v ? "" : v;
  }

  function fchips(act, group, pairs, sel) {
    return pairs.map(function (p) {
      var on = Array.isArray(sel) ? sel.indexOf(p[0]) > -1 : sel === p[0];
      return '<button class="chip" data-act="' + act + '" data-id="' + group + ":" + C.esc(p[0]) + '" aria-pressed="' + on + '">' + C.esc(p[1]) + "</button>";
    }).join("");
  }

  function fgroup(label, html, hint) {
    return '<div class="fgroup"><span class="field__label">' + C.esc(label) + '</span><div class="chips fgroup__chips">' + html + "</div>" +
      (hint ? '<span class="field__hint">' + C.esc(hint) + "</span>" : "") + "</div>";
  }

  function stripHtml(items, act, clearAct) {
    if (!items.length) return "";
    return '<div class="active" role="group" aria-label="Filtros activos">' + items.map(function (i) {
      return '<button class="chip chip--x" data-act="' + act + '" data-id="' + C.esc(i.id) + '" aria-label="Quitar filtro ' + C.esc(i.label) + '">' + C.esc(i.label) + ' <span aria-hidden="true">×</span></button>';
    }).join("") + '<button class="btn btn--text btn--sm" data-act="' + clearAct + '">Limpiar todo</button></div>';
  }

  function toggleBtn(act, open, n) {
    return '<button class="btn btn--sm' + (n ? " btn--on" : "") + '" data-act="' + act + '" aria-expanded="' + open + '">Filtros' + (n ? " (" + n + ")" : "") + "</button>";
  }

  /* ---------- Vista: Comunidad ---------- */

  function taste(entriesById) {
    var p = { type: {}, genre: {}, theme: {}, tag: {}, any: false };
    function add(e) {
      if (!e) return;
      p.any = true; bump(p.type, typeOf(e));
      (e.genres || []).forEach(function (g) { bump(p.genre, g); });
      (e.themes || []).forEach(function (t) { bump(p.theme, t); });
      (e.tags || []).forEach(function (t) { bump(p.tag, t); });
    }
    C.ST.saved().concat(C.ST.liked()).forEach(function (id) { add(entriesById[id]); });
    C.ST.entries().forEach(add);
    return p;
  }

  function forYouScore(e, p, counts) {
    var s = Math.log(1 + popularity(e, counts)), days = (Date.now() - Date.parse(e.createdAt)) / 864e5;
    s += Math.max(0, 3 - days / 5) + (e.dailyStatus === "featured" ? 2 : 0);
    if (!p.any) return s;
    s += 2 * (p.type[typeOf(e)] || 0);
    (e.genres || []).forEach(function (g) { s += 2 * (p.genre[g] || 0); });
    (e.themes || []).forEach(function (t) { s += 1.5 * (p.theme[t] || 0); });
    (e.tags || []).forEach(function (t) { s += (p.tag[t] || 0); });
    return s;
  }

  function sortEntries(list, order, counts, entriesById) {
    if (order === "recent") return list.sort(newestFirst);
    var fn, p;
    if (order === "foryou") { p = taste(entriesById); fn = function (e) { return forYouScore(e, p, counts); }; }
    else if (order === "featured") fn = function (e) { return (e.dailyStatus === "featured" ? 1000 : 0) + popularity(e, counts); };
    else if (order === "commented") fn = function (e) { return counts["entry:" + e.id] || 0; };
    else if (order === "saved") fn = savesOf;
    else fn = function (e) { return popularity(e, counts); };
    return sortBy(list, fn);
  }

  function communityList(counts) {
    var CState = C.S.c, q = C.norm(CState.q.trim()), entries = allEntries();
    var entriesById = {};
    entries.forEach(function (e) { entriesById[e.id] = e; });

    var list = entries
      .filter(function (e) { return e.visibility === "public" && e.publishedBy !== C.D.CATALOG_PUBLISHER; })
      .filter(function (e) { return !q || C.norm([e.text, e.title, e.authorName, e.source, (e.tags || []).join(" ")].join(" ")).indexOf(q) > -1; })
      .filter(function (e) { return !CState.type || typeOf(e) === CState.type; })
      .filter(function (e) { return !CState.genre || (e.genres || []).indexOf(CState.genre) > -1; })
      .filter(function (e) { return !CState.themes.length || (e.themes || []).some(function (t) { return CState.themes.indexOf(t) > -1; }); })
      .filter(function (e) { return !CState.tags.length || (e.tags || []).some(function (t) { return CState.tags.indexOf(t) > -1; }); })
      .filter(function (e) { return !CState.len || lenOf(e) === CState.len; });
    if (CState.held) {
      var pos = {};
      CState.held.forEach(function (id, i) { pos[id] = i; });
      return list.sort(function (a, b) { return (pos[a.id] == null ? -1 : pos[a.id]) - (pos[b.id] == null ? -1 : pos[b.id]); });
    }
    list = sortEntries(list, CState.order, counts, entriesById);
    CState.last = list.map(function (e) { return e.id; });
    return list;
  }

  function cCount(F) { return (F.type ? 1 : 0) + (F.genre ? 1 : 0) + (F.len ? 1 : 0) + F.themes.length + F.tags.length; }

  function cActive() {
    var F = C.S.c, out = [], D = C.D;
    if (F.q.trim()) out.push({ id: "q:", label: "“" + F.q.trim() + "”" });
    if (F.type) out.push({ id: "type:" + F.type, label: labelOf(D.WRITING_TYPES, F.type) });
    if (F.genre) out.push({ id: "genre:" + F.genre, label: labelOf(D.GENRES, F.genre) });
    F.themes.forEach(function (t) { out.push({ id: "themes:" + t, label: labelOf(D.LIT_THEMES, t) }); });
    F.tags.forEach(function (t) { out.push({ id: "tags:" + t, label: "#" + t }); });
    if (F.len) out.push({ id: "len:" + F.len, label: labelOf(LENS, F.len) });
    return out;
  }

  function topTags() {
    var map = {};
    allEntries().forEach(function (e) {
      if (e.visibility === "public" && e.publishedBy !== C.D.CATALOG_PUBLISHER) (e.tags || []).forEach(function (t) { bump(map, t); });
    });
    var list = Object.keys(map).sort(function (a, b) { return map[b] - map[a] || (a < b ? -1 : 1); }).slice(0, 14);
    C.S.c.tags.forEach(function (t) { if (list.indexOf(t) < 0) list.push(t); });
    return list.map(function (t) { return [t, "#" + t]; });
  }

  function renderFeed() {
    var counts = commentCountsMap();
    var list = communityList(counts), act = cActive();
    C.$("#cmeta").innerHTML = stripHtml(act, "cf", "cClear") +
      '<p class="muted" aria-live="polite">' + list.length + (list.length === 1 ? " escrito" : " escritos") + "</p>";
    C.$("#feed").innerHTML = list.length
      ? list.map(function (e) { return entryCard(e, { feed: true }, counts); }).join("")
      : '<div class="stack"><p class="empty">' + (act.length ? "Ningún escrito reúne todos esos filtros." : "Aún no hay escritos públicos. Publica el primero con «+».") + "</p>" +
        (act.length ? '<button class="btn btn--sm" data-act="cClear">Limpiar filtros</button>' : "") + "</div>";
  }

  function renderCommunity() {
    var F = C.S.c, tags = topTags(), D = C.D;
    var panel = F.open
      ? '<div class="fpanel surface">' +
          fgroup("Tipo de escrito", fchips("cf", "type", D.WRITING_TYPES, F.type)) +
          fgroup("Género literario", fchips("cf", "genre", D.GENRES, F.genre)) +
          fgroup("Temática (varias a la vez)", fchips("cf", "themes", D.LIT_THEMES, F.themes)) +
          (tags.length ? fgroup("Etiquetas", fchips("cf", "tags", tags, F.tags)) : "") +
          fgroup("Extensión", fchips("cf", "len", LENS, F.len), "Cortos: hasta " + D.LEN_BOUNDS.short + " caracteres · Medianos: hasta " + D.LEN_BOUNDS.medium + " · Largos: más.") +
        "</div>" : "";
    C.$("#view-community").innerHTML =
      '<div class="stack">' +
        '<div class="row"><label class="sr-only" for="search">Buscar por texto o autor</label>' +
          '<input id="search" type="search" class="grow" placeholder="Buscar por texto o autor" value="' + C.esc(F.q) + '">' + toggleBtn("cToggle", F.open, cCount(F)) + "</div>" +
        '<div class="chips nowrap-scroll chips--fade" role="group" aria-label="Ordenar escritos">' + fchips("cf", "order", C_ORDERS, F.order) + "</div>" +
        panel + '<div id="cmeta" class="stack"></div><div class="feed" id="feed"></div>' +
      "</div>";
    renderFeed();
  }

  /* ---------- Vista: Tertulia ---------- */

  function snippet(e) {
    var line = e.text.split("\n")[0];
    return "“" + (line.length > 60 ? line.slice(0, 60) + "…" : line) + "” — " + e.authorName;
  }

  function buildTopicStatsMap() {
    var grouped = {};
    allComments().forEach(function (c) {
      if (c.targetType !== "topic") return;
      var g = grouped[c.targetId] || (grouped[c.targetId] = { replies: 0, who: {}, last: "" });
      g.replies++;
      g.who[c.publishedBy] = true;
      if (!g.last || c.createdAt > g.last) g.last = c.createdAt;
    });
    return grouped;
  }

  function topicStatsFrom(t, grouped) {
    var g = grouped ? grouped[t.id] : null;
    if (!grouped) {
      var cs = commentsFor("topic", t.id), who = {};
      cs.forEach(function (c) { who[c.publishedBy] = true; });
      if (t.publishedBy !== C.D.CATALOG_PUBLISHER) who[t.publishedBy] = true;
      var last = cs.length ? cs[cs.length - 1].createdAt : t.createdAt;
      return { replies: cs.length, people: Object.keys(who).length, last: last > t.createdAt ? last : t.createdAt };
    }
    var whoMap = g ? Object.assign({}, g.who) : {};
    if (t.publishedBy !== C.D.CATALOG_PUBLISHER) whoMap[t.publishedBy] = true;
    var lastAt = g && g.last > t.createdAt ? g.last : t.createdAt;
    return { replies: g ? g.replies : 0, people: Object.keys(whoMap).length, last: lastAt };
  }

  function isQuestion(t) { return t.type === "pregunta" || t.title.indexOf("?") > -1 || t.title.indexOf("¿") > -1; }
  function isBusy(s) { return s.replies >= 4 && s.people >= 3; }
  function needsAnswer(t) { return t.type === "pregunta" && !t.resolved && t.status === "open"; }

  function topicList() {
    var T = C.S.t, q = C.norm(T.q.trim()), grouped = buildTopicStatsMap();
    var rows = allTopics().map(function (t) { return { t: t, s: topicStatsFrom(t, grouped) }; }).filter(function (r) {
      var t = r.t, s = r.s;
      if (q && C.norm([t.title, t.prompt, t.authorName, t.tags.join(" ")].join(" ")).indexOf(q) < 0) return false;
      if (T.type && (t.type || "libre") !== T.type) return false;
      if (T.themes.length && T.themes.indexOf(t.theme) < 0) return false;
      if (T.flags.indexOf("questions") > -1 && !isQuestion(t)) return false;
      if (T.flags.indexOf("debates") > -1 && !(t.type === "debate" && t.status === "open")) return false;
      if (T.flags.indexOf("busy") > -1 && !isBusy(s)) return false;
      if (T.flags.indexOf("noreply") > -1 && s.replies > 0) return false;
      if (T.order === "unresolved" && !needsAnswer(t)) return false;
      return true;
    });
    var val = T.order === "active" ? function (r) { return Date.parse(r.s.last); }
      : T.order === "commented" ? function (r) { return r.s.replies; }
      : T.order === "popular" ? function (r) { return r.s.people * 2 + r.s.replies; }
      : function (r) { return Date.parse(r.t.createdAt); };
    return rows.sort(function (a, b) { return val(b) - val(a) || (a.t.createdAt < b.t.createdAt ? 1 : -1); });
  }

  function tCount(T) { return (T.type ? 1 : 0) + T.themes.length + T.flags.length; }

  function tActive() {
    var T = C.S.t, out = [], D = C.D;
    if (T.q.trim()) out.push({ id: "q:", label: "“" + T.q.trim() + "”" });
    if (T.type) out.push({ id: "type:" + T.type, label: labelOf(D.CONV_TYPES, T.type) });
    T.themes.forEach(function (t) { out.push({ id: "themes:" + t, label: labelOf(D.CONV_THEMES, t) }); });
    T.flags.forEach(function (f) { out.push({ id: "flags:" + f, label: labelOf(T_FLAGS, f) }); });
    return out;
  }

  function topicBadges(t, s) {
    return (isBusy(s) ? '<span class="badge">En marcha</span>' : "") +
      (t.resolved ? '<span class="badge badge--quiet">Resuelta</span>' : "") +
      (t.status === "closed" ? '<span class="badge badge--quiet">Cerrado</span>' : "");
  }
  function plural(n, one, many) { return "<b>" + n + "</b> " + (n === 1 ? one : many); }

  function convCard(r) {
    var t = r.t, s = r.s, hot = isBusy(s), esc = C.esc, D = C.D;
    return '<article class="conv surface' + (hot ? " conv--hot" : "") + '">' +
      '<button class="conv__main" data-act="pickTopic" data-id="' + esc(t.id) + '">' +
        '<span class="conv__top"><span class="conv__type">' + esc(labelOf(D.CONV_TYPES, t.type || "libre")) + "</span>" + topicBadges(t, s) + "</span>" +
        '<span class="conv__title">' + esc(t.title) + "</span>" +
        (t.prompt ? '<span class="conv__prompt">' + esc(t.prompt) + "</span>" : "") +
        '<span class="conv__meta">' + esc(t.authorName) + " · " + esc(fmtDate(t.createdAt)) + (t.theme ? " · " + esc(labelOf(D.CONV_THEMES, t.theme)) : "") + "</span>" +
        (t.tags.length ? '<span class="conv__tags">' + t.tags.map(function (g) { return "#" + esc(g); }).join(" ") + "</span>" : "") +
      "</button>" +
      '<div class="conv__foot"><span class="conv__stats">' + plural(s.replies, "respuesta", "respuestas") + " · " + plural(s.people, "participante", "participantes") +
        " · " + (s.replies ? "última respuesta " + esc(ago(s.last)) : "sin respuestas aún") + "</span>" +
        (t.status === "open" ? actBtn("replyTopic", t.id, "Responder") : "") + "</div></article>";
  }

  function renderConvs() {
    var rows = topicList(), act = tActive();
    C.$("#tmeta").innerHTML = stripHtml(act, "tf", "tClear") +
      '<p class="muted" aria-live="polite">' + rows.length + (rows.length === 1 ? " conversación" : " conversaciones") + "</p>";
    C.$("#convs").innerHTML = rows.length
      ? rows.map(convCard).join("")
      : '<div class="stack"><p class="empty">' + (act.length ? "Ninguna conversación reúne todos esos filtros." : "Aún no hay conversaciones. Abre la primera con «Nuevo tema».") + "</p>" +
        (act.length ? '<button class="btn btn--sm" data-act="tClear">Limpiar filtros</button>' : "") + "</div>";
  }

  function renderTopic(t) {
    var s = topicStatsFrom(t, null), map = entryMap();
    var related = t.entryIds.map(function (id) { return map[id]; }).filter(Boolean);
    var mine = C.ST.topics().some(function (x) { return x.id === t.id; });
    var esc = C.esc, D = C.D;
    C.$("#view-tertulia").innerHTML =
      '<div class="stack">' +
        '<div class="row"><button class="btn btn--sm" data-act="backTopics">‹ Conversaciones</button><span class="grow"></span>' +
          (t.status === "open" ? '<button class="btn btn--sm btn--on" data-act="focusReply">Responder</button>' : "") + "</div>" +
        '<article class="conv conv--detail surface">' +
          '<div class="conv__top"><span class="conv__type">' + esc(labelOf(D.CONV_TYPES, t.type || "libre")) + "</span>" + topicBadges(t, s) + "</div>" +
          '<h3 class="conv__title">' + esc(t.title) + "</h3>" +
          (t.prompt ? bodyHtml("conv__prompt conv__prompt--full", t.prompt, t.promptDoc, "tertulia") : "") +
          '<p class="conv__meta">' + esc(t.authorName) + " · " + esc(fmtDate(t.createdAt)) + (t.editedAt ? " · editado" : "") + (t.theme ? " · " + esc(labelOf(D.CONV_THEMES, t.theme)) : "") + (mine ? " " + editBadges("topic", t, true) : "") + "</p>" +
          (t.tags.length ? '<p class="conv__tags">' + t.tags.map(function (g) { return "#" + esc(g); }).join(" ") + "</p>" : "") +
          '<p class="conv__stats">' + plural(s.replies, "respuesta", "respuestas") + " · " + plural(s.people, "participante", "participantes") + "</p>" +
          (mine && editableNow("topic", t) ? '<button class="btn btn--sm" data-act="editTopic" data-id="' + esc(t.id) + '">Editar tema</button>' : "") +
          (mine && t.type === "pregunta" ? '<button class="btn btn--sm" data-act="resolveTopic" data-id="' + esc(t.id) + '">' + (t.resolved ? "Reabrir pregunta" : "Marcar como resuelta") + "</button>" : "") +
          (related.length ? '<div class="stack"><span class="muted">Lecturas relacionadas</span>' +
            related.map(function (e) { return actBtn("comments", e.id, esc(snippet(e))); }).join("") + "</div>" : "") +
          threadHtml("topic", t.id, t.status === "closed") +
        "</article>" +
      "</div>";
  }

  function renderTertulia() {
    var t = C.S.topicId && topicById(C.S.topicId);
    if (t) { renderTopic(t); return; }
    C.S.topicId = null;
    var T = C.S.t, D = C.D;
    var panel = T.open
      ? '<div class="fpanel surface">' +
          fgroup("Tipo de conversación", fchips("tf", "type", D.CONV_TYPES, T.type)) +
          fgroup("Categoría temática (varias a la vez)", fchips("tf", "themes", D.CONV_THEMES, T.themes)) +
          fgroup("Mostrar solo", fchips("tf", "flags", T_FLAGS, T.flags)) +
        "</div>" : "";
    C.$("#view-tertulia").innerHTML =
      '<div class="stack">' +
        '<div class="row"><h2 class="grow">Tertulia</h2>' +
          '<button class="btn btn--sm" data-act="randomTopic">Al azar</button>' +
          '<button class="btn btn--sm btn--primary-inline" data-act="newTopic">Nuevo tema</button></div>' +
        '<p class="muted">Un espacio para preguntar, debatir y responder entre todos.</p>' +
        '<div class="row"><label class="sr-only" for="tsearch">Buscar conversaciones</label>' +
          '<input id="tsearch" type="search" class="grow" placeholder="Buscar conversaciones" value="' + C.esc(T.q) + '">' + toggleBtn("tToggle", T.open, tCount(T)) + "</div>" +
        '<div class="chips nowrap-scroll chips--fade" role="group" aria-label="Ordenar conversaciones">' + fchips("tf", "order", T_ORDERS, T.order) + "</div>" +
        panel + '<div id="tmeta" class="stack"></div><div class="feed" id="convs"></div>' +
      "</div>";
    renderConvs();
  }

  /* ---------- Vista: Biblioteca ---------- */

  /* ---------- Vista: Perfil ---------- */

  function dayKey(d) { return d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate(); }

  /* Racha: días seguidos (hasta hoy o, si hoy aún no, hasta ayer) en los que se creó al menos un escrito propio. */
  function writingStreak() {
    var days = {};
    C.ST.entries().forEach(function (e) {
      var t = Date.parse(e.createdAt);
      if (!isNaN(t)) days[dayKey(new Date(t))] = 1;
    });
    var d = new Date(), n = 0;
    d.setHours(12, 0, 0, 0);
    if (!days[dayKey(d)]) d.setDate(d.getDate() - 1);
    while (days[dayKey(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  /* Título de una obra; si no tiene, su primer verso o línea. */
  function entryHeading(e) {
    if (e.title) return e.title;
    var line = (String(e.text).split("\n").filter(function (l) { return l.trim(); })[0] || "").trim();
    return line.length > 70 ? line.slice(0, 70).replace(/\s+\S*$/, "") + "\u2026" : line;
  }

  /* Alcance real de un escrito propio: solo lo que existe en los datos. */
  function reachText(e) {
    var LOCAL = C.D.LOCAL_USER_ID, parts = [];
    var saves = e.savedCount || 0, likes = e.likeCount || 0;
    var cm = commentsFor("entry", e.id).filter(function (c) { return c.publishedBy !== LOCAL; }).length;
    if (saves) parts.push(saves + (saves === 1 ? " guardado" : " guardados"));
    if (likes) parts.push("\u2665 " + likes);
    if (cm) parts.push(cm + (cm === 1 ? " comentario" : " comentarios"));
    return parts.join(" \u00B7 ");
  }

  function workItem(e, isDraft) {
    var esc = C.esc;
    var canEdit = editableNow("entry", e);
    var meta = [labelOf(C.D.WRITING_TYPES, typeOf(e)), fmtDate(isDraft ? e.createdAt : (e.publishedAt || e.createdAt))];
    var reach = isDraft ? "" : reachText(e);
    if (reach) meta.push(reach);
    var badges = (isDraft ? '<span class="badge badge--quiet">Privado</span>' : "") + editBadges("entry", e, true);
    var main = isDraft && canEdit ? "edit" : "readEntry";     // un borrador se retoma en el editor; lo publicado se lee
    return '<li class="pf-item"><button class="pf-item__main" data-act="' + main + '" data-id="' + esc(e.id) + '">' +
        '<span class="pf-item__title">' + esc(entryHeading(e)) + "</span>" +
        '<span class="pf-item__meta">' + esc(meta.join(" \u00B7 ")) + "</span></button>" +
      (badges ? '<div class="pf-item__badges">' + badges + "</div>" : "") +
      '<div class="pf-item__acts">' +
        (canEdit ? actBtn("edit", e.id, isDraft ? "Continuar" : "Editar") : "") +
        actBtn("del", e.id, "Eliminar", " btn--danger") + "</div></li>";
  }

  function renderProfile() {
    var ST = C.ST, p = ST.profile(), esc = C.esc;
    var tab = C.S.pf === "drafts" ? "drafts" : "published";
    var mine = ST.entries().slice().sort(newestFirst);
    var published = mine.filter(function (e) { return e.visibility !== "private"; });
    var drafts = mine.filter(function (e) { return e.visibility === "private"; });
    var streak = writingStreak();
    var stats = [[published.length, "Publicados"], [streak, streak === 1 ? "D\u00EDa de racha" : "D\u00EDas de racha"], [ST.saved().length, "Guardados"]];
    var list = tab === "published" ? published : drafts;
    var tabs = [["published", "Publicados (" + published.length + ")"], ["drafts", "Borradores (" + drafts.length + ")"]];

    var body;
    if (list.length) {
      body = (tab === "drafts" ? '<p class="field__hint">Los borradores son privados: solo t\u00FA puedes verlos.</p>' : "") +
        '<ul class="pf-list">' + list.map(function (e) { return workItem(e, tab === "drafts"); }).join("") + "</ul>";
    } else if (tab === "published") {
      body = '<div class="empty-state"><p><b>A\u00FAn no has publicado nada</b></p><p class="muted">Lo que publiques aparecer\u00E1 aqu\u00ED.</p><button class="btn btn--sm" data-act="newEntry">Escribir algo</button></div>';
    } else {
      body = '<div class="empty-state"><p><b>Sin borradores</b></p><p class="muted">Al escribir, elige \u00ABSolo yo\u00BB para guardarlo aqu\u00ED.</p><button class="btn btn--sm" data-act="newEntry">Escribir algo</button></div>';
    }

    C.$("#view-profile").innerHTML = '<div class="profile">' +
      '<header class="pf-head">' +
        '<button class="pf-gear" data-act="openSettings" aria-label="Ajustes" title="Ajustes">' + icon("gear") + "</button>" +
        '<span class="avatar avatar--lg" aria-hidden="true">' + esc(initials(p.signature)) + "</span>" +
        '<h2 class="pf-name">' + esc(p.signature) + "</h2>" +
        '<p class="pf-handle">' + (p.handle ? "@" + esc(p.handle) : "Sin @usuario todav\u00EDa") + (p.location ? " \u00B7 " + esc(p.location) : "") + "</p>" +
        (p.bio ? '<p class="pf-bio">' + esc(p.bio) + "</p>" : "") +
        '<button class="btn btn--sm pf-edit" data-act="editProfile">Editar perfil</button>' +
      "</header>" +
      '<div class="pf-stats" role="group" aria-label="Resumen de actividad">' + stats.map(function (s) {
        return '<div class="pf-stat"><b>' + s[0] + "</b><span>" + s[1] + "</span></div>";
      }).join("") + "</div>" +
      '<section class="pf-work" aria-labelledby="pf-work-title">' +
        '<div class="pf-work__head"><h3 class="pf-work__title" id="pf-work-title">Tu obra</h3>' +
          '<button class="btn btn--text" data-act="newEntry">Escribir</button></div>' +
        '<div class="pf-tabs" role="group" aria-label="Tu obra">' + tabs.map(function (x) {
          return '<button class="pf-tab" data-act="pfTab" data-id="' + x[0] + '" aria-pressed="' + (x[0] === tab) + '">' + esc(x[1]) + "</button>";
        }).join("") + "</div>" +
        body +
      "</section></div>";
  }

  /* ---------- Vista: Biblioteca (lo que guardas; tu propia obra vive en el Perfil) ---------- */

  function renderLibrary() {
    var map = entryMap(), counts = commentCountsMap();
    var saved = C.ST.saved().reverse().map(function (id) { return map[id]; }).filter(Boolean);
    var body = saved.length
      ? '<div class="feed">' + saved.map(function (e) { return entryCard(e, null, counts); }).join("") + "</div>"
      : '<div class="empty-state"><p><b>A\u00FAn no guardas nada</b></p><p class="muted">Toca Guardar en cualquier lectura que te guste.</p><button class="btn btn--sm" data-act="goToday">Ir a Hoy</button></div>';
    C.$("#view-library").innerHTML = '<div class="stack"><div class="lib-head"><h2 class="greeting__title">Guardados</h2><span class="muted">' + saved.length + "</span></div>" + body + "</div>";
  }

  /* ---------- Vista: Ajustes ---------- */

  function switchRow(key, label, hint, on) {
    return '<label class="switch"><span class="switch__text">' + C.esc(label) + '<span class="field__hint">' + C.esc(hint) + "</span></span>" +
      '<input type="checkbox" role="switch" data-pref="' + key + '"' + (on ? " checked" : "") + "></label>";
  }

  function chipRow(label, key, options, current) {
    return '<div class="field"><span class="field__label">' + C.esc(label) + '</span>' +
      '<div class="chips nowrap-scroll" role="group" aria-label="' + C.esc(label) + '">' +
      options.map(function (o) {
        return '<button class="chip" data-act="setPref" data-id="' + key + ":" + o[0] + '" aria-pressed="' + (o[0] === current) + '">' + C.esc(o[1]) + "</button>";
      }).join("") + "</div></div>";
  }

  function captureProfileDraft(form) {
    if (!form) return;
    C.S.profileDraft = {
      signature: form.elements.signature ? form.elements.signature.value : "",
      handle: form.elements.handle ? form.elements.handle.value : "",
      bio: form.elements.bio ? form.elements.bio.value : "",
      location: form.elements.location ? form.elements.location.value : ""
    };
  }

  function profileFormHtml() {
    var p = C.ST.profile(), L = C.ST.LIMITS, d = C.S.profileDraft, esc = C.esc;
    var sigVal = d ? d.signature : (p.signature === "Tú" ? "" : p.signature);
    var handleVal = d ? d.handle : p.handle;
    var bioVal = d ? d.bio : p.bio;
    var locVal = d ? d.location : p.location;
    var prevName = sigVal.trim() || "Tú";
    var locs = LOCATIONS.slice();
    if (locVal && locs.indexOf(locVal) < 0) locs.push(locVal);
    return '<form class="form" data-form="profile" novalidate>' +
      '<div class="row"><span class="avatar" id="avatar" aria-hidden="true">' + esc(initials(prevName)) + "</span>" +
        '<div class="byline grow"><b id="prev-name">' + esc(prevName) + '</b><span id="prev-handle">' + (handleVal ? "@" + esc(handleVal) : "Sin identificador") + "</span></div></div>" +
      '<div class="field"><label for="inp-signature">Firma de autor</label>' +
        '<input id="inp-signature" name="signature" maxlength="40" value="' + esc(sigVal) + '" placeholder="Tu nombre o seudónimo" autocomplete="nickname"></div>' +
      '<div class="field"><label for="inp-handle">Identificador (@usuario)</label>' +
        '<input id="inp-handle" name="handle" maxlength="' + L.handle + '" value="' + esc(handleVal) + '" placeholder="usuario" autocapitalize="none" autocorrect="off" spellcheck="false">' +
        '<span class="field__hint">3 a ' + L.handle + " caracteres: minúsculas, números y guion bajo. Será único cuando existan las cuentas; por ahora solo se guarda aquí.</span></div>" +
      '<div class="field"><label for="inp-bio">Biografía breve</label>' +
        '<textarea id="inp-bio" name="bio" class="textarea--short" maxlength="' + L.bio + '">' + esc(bioVal) + "</textarea>" +
        '<span class="counter" id="bio-count">' + bioVal.length + "/" + L.bio + "</span></div>" +
      '<div class="field"><label for="inp-location">País (opcional)</label><select id="inp-location" name="location">' +
        locs.map(function (c) { return '<option value="' + esc(c) + '"' + (locVal === c ? " selected" : "") + ">" + esc(c || "Prefiero no compartir mi país") + "</option>"; }).join("") +
      "</select>" +
      '<span class="field__hint">Solo se guarda el país, nunca tu ciudad ni tu ubicación exacta. Cuando haya cuentas, se mostrará únicamente si eliges uno.</span></div>' +
      '<button class="btn btn--primary" type="submit" id="btn-profile">Guardar perfil</button></form>';
  }

  function pendingRow(label, hint) {
    return '<div class="pending"><span class="pending__text">' + C.esc(label) + '<span class="field__hint">' + C.esc(hint) + "</span></span>" +
      '<span class="badge badge--quiet">Pendiente</span></div>';
  }

  function appearanceHtml() {
    var cur = C.ST.theme(), pr = C.ST.prefs(), esc = C.esc;
    var themes = THEMES.map(function (t) {
      return '<button class="theme-opt" data-act="setTheme" data-id="' + t[0] + '" aria-pressed="' + (t[0] === cur) + '">' +
        '<span class="swatch" aria-hidden="true">' + t[2].map(function (c) { return '<i style="background:' + c + '"></i>'; }).join("") + "</span>" +
        "<span>" + esc(t[1]) + "</span></button>";
    }).join("");
    return '<section class="sgroup" aria-labelledby="sg-look"><h3 class="sgroup__title" id="sg-look">Apariencia</h3>' +
      '<div class="field"><span class="field__label">Tema de color</span><div class="theme-grid" role="group" aria-label="Tema de color">' + themes + "</div></div>" +
      chipRow("Tipograf\u00EDa de lectura", "fontSize", FONT_OPTS, pr.fontSize) +
      '<p class="post__text">La lectura se ajusta a tu medida.</p></section>';
  }

  function preferencesHtml() {
    var pr = C.ST.prefs(), blocked = C.ST.blocked(), esc = C.esc;
    var list = blocked.length
      ? blocked.map(function (b) {
          return '<div class="row"><span class="grow">' + esc(b.name) + ' <span class="muted">\u00B7 ' + (b.kind === "blocked" ? "bloqueado" : "silenciado") + "</span></span>" +
            actBtn("unblock", b.id, "Quitar") + "</div>";
        }).join("")
      : '<p class="muted">No has silenciado ni bloqueado a nadie. Cuando haya comunidad con cuentas, podr\u00E1s gestionarlo desde aqu\u00ED.</p>';
    return '<section class="sgroup" aria-labelledby="sg-prefs"><h3 class="sgroup__title" id="sg-prefs">Preferencias</h3>' +
      chipRow("Visibilidad al crear un escrito", "defaultVisibility", VIS_OPTS, pr.defaultVisibility) +
      chipRow("Cambio de la lectura de Hoy", "dailyFreq", FREQ_OPTS, String(pr.dailyFreq)) +
      '<p class="field__hint">' + esc(FREQ_HINT[pr.dailyFreq]) + "</p>" +
      pendingRow("Idioma", "Por ahora Verba solo est\u00E1 en espa\u00F1ol.") +
      pendingRow("Notificaciones", "Necesitan cuentas y un servidor que las env\u00EDe.") +
      '<div class="stack"><span class="field__label">Filtros de contenido \u00B7 autores silenciados y bloqueados</span>' + list + "</div></section>";
  }

  function accountSettingsHtml() {
    var pv = C.ST.privacy(), last = C.ST.lastBackup();
    return '<section class="sgroup" aria-labelledby="sg-acct"><div class="row"><h3 class="sgroup__title grow" id="sg-acct">Cuenta</h3>' +
        '<span class="badge badge--quiet">Modo local \u00B7 Sin sincronizar</span></div>' +
      pendingRow("Correo electr\u00F3nico", "Llegar\u00E1 con las cuentas. Mientras tanto todo vive en este dispositivo.") +
      '<div class="stack"><span class="field__label">Privacidad</span>' +
        switchRow("allowComments", "Permitir comentarios en mis escritos p\u00FAblicos", "Si lo apagas, tus escritos se leen sin formulario de comentarios.", pv.allowComments) +
        switchRow("dailyEligible", "Permitir que mis textos sean destacados en Hoy", "Si lo apagas, tus textos salen de la rotaci\u00F3n de Hoy.", pv.dailyEligible) + "</div>" +
      '<div class="stack"><span class="field__label">Exportaci\u00F3n de escritos</span>' +
        '<p class="muted">\u00DAltimo respaldo: ' + (last ? C.esc(new Date(last).toLocaleDateString("es-DO", { day: "numeric", month: "short", year: "numeric" })) : "nunca") +
        ". El respaldo incluye tus escritos y borradores. Al importar, el archivo se suma a lo que ya tienes en este dispositivo.</p>" +
        '<button class="btn btn--primary" data-act="export">Exportar escritos y respaldo</button>' +
        '<button class="btn" data-act="import">Importar respaldo</button>' +
        '<button class="btn btn--text btn--danger" data-act="resetData">Restablecer datos locales\u2026</button></div>' +
      pendingRow("Cerrar sesi\u00F3n", "No hay sesi\u00F3n que cerrar: a\u00FAn no existen las cuentas.") + "</section>";
  }

  function syncProfilePreview() {
    var s = C.$("#inp-signature"), h = C.$("#inp-handle");
    if (!s || !h) return;
    var name = s.value.trim() || "Tú";
    C.$("#avatar").textContent = initials(name);
    C.$("#prev-name").textContent = name;
    C.$("#prev-handle").textContent = h.value ? "@" + h.value : "Sin identificador";
  }

  function renderSettings() {
    C.$("#view-settings").innerHTML = '<div class="stack"><div class="set-head">' +
      '<button class="btn btn--text set-back" data-act="goProfile">' + icon("prev") + "<span>Perfil</span></button>" +
      '<h2 class="set-title" id="settingsTitle">Ajustes</h2></div>' +
      appearanceHtml() + preferencesHtml() + accountSettingsHtml() + "</div>";
  }

  /* ---------- Paneles y formularios ---------- */

  function commentsPanel(entryId) {
    var e = entryById(entryId);
    if (!e) return { title: "Comentarios", html: '<p class="empty">Esta lectura ya no existe.</p>' };
    var off = e.publishedBy === C.D.LOCAL_USER_ID && !C.ST.privacy().allowComments
      ? "Los comentarios están desactivados en tus escritos (Ajustes › Cuenta › Privacidad)." : false;
    var saved = C.ST.isSaved(e.id);
    var bar = '<div class="post__foot">' + likeBtn(e) + actBtn("save", e.id, withCount(saved ? "Guardado" : "Guardar", savesOf(e))) +
      actBtn("copy", e.id, "Copiar") + actBtn("shareImage", e.id, "Imagen") + "</div>";
    return { title: "Comentarios", html: entryCard(e, { bare: true }) + bar + threadHtml("entry", e.id, off) };
  }

  function pickSet(name, label, pairs, chosen) {
    return '<fieldset class="pickset"><legend class="field__label">' + C.esc(label) + ' <span class="field__hint">(hasta ' + C.ST.LIMITS.pick + ")</span></legend>" +
      '<div class="chips pickset__chips">' + pairs.map(function (p) {
        return '<label class="pick"><input type="checkbox" name="' + name + '" value="' + p[0] + '"' + (chosen.indexOf(p[0]) > -1 ? " checked" : "") + "><span>" + C.esc(p[1]) + "</span></label>";
      }).join("") + "</div></fieldset>";
  }

  function optionsHtml(pairs, current) {
    return pairs.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === current ? " selected" : "") + ">" + C.esc(p[1]) + "</option>"; }).join("");
  }

  function entryFormHtml(entry, preset) {
    var ST = C.ST, D = C.D, esc = C.esc;
    var v = entry || {
      kind: "poem", title: "", text: "", authorName: ST.signature(), source: "", tags: [], genres: [], themes: [],
      visibility: (preset && preset.visibility) || "private",
      dailyCandidate: !!(preset && preset.daily)
    };
    var type = entry ? typeOf(entry) : "";
    var L = ST.LIMITS;
    var hasClass = (v.genres || []).length || (v.themes || []).length;
    var slot = entry ? "entry:" + entry.id : "entry:new";
    var statusHtml = entry ? statLine("entry", entry.id, true)
      : '<p class="edit-status">Los borradores privados se editan sin límite. Si lo publicas, tendrás ' + P.formatRemaining(P.WINDOWS.entry) + " para editarlo; después será de solo lectura.</p>";

    return '<form class="form" data-form="entry" data-id="' + esc(entry ? entry.id : "") + '">' +
      '<div class="field"><label for="f-title">Título (opcional)</label><input id="f-title" name="title" maxlength="' + L.title + '" value="' + esc(v.title) + '"></div>' +
      statusHtml +
      '<div class="field"><label id="f-text-label" for="f-text">Contenido</label>' +
        E.hostHtml({ kind: "entry", profile: "escritos", id: "f-text", labelId: "f-text-label", name: "text", max: L.text, doc: v.doc, text: v.text, placeholder: "Escribe aquí…", draftSlot: slot, sticky: true, required: true }) + "</div>" +
      '<div class="field"><label for="f-type">Tipo de escrito</label><select id="f-type" name="type" required>' +
        '<option value=""' + (type ? "" : " selected") + " disabled>Elige un tipo</option>" + optionsHtml(D.WRITING_TYPES, type) + "</select></div>" +
      '<details class="more"' + (hasClass ? " open" : "") + "><summary>Género y temática (opcional)</summary><div class=\"form\">" +
        pickSet("genres", "Género", D.GENRES, v.genres || []) + pickSet("themes", "Temática", D.LIT_THEMES, v.themes || []) + "</div></details>" +
      '<div class="field"><label for="f-tags">Etiquetas (hasta ' + FORM_TAGS + ', separadas por coma)</label><input id="f-tags" name="tags" value="' + esc((v.tags || []).join(", ")) + '" placeholder="lluvia, ausencia"></div>' +
      '<div class="field"><span class="field__label" id="f-vis">Visibilidad</span>' +
        '<div class="segmented" role="radiogroup" aria-labelledby="f-vis">' +
          '<label><input type="radio" name="visibility" value="private"' + (v.visibility === "private" ? " checked" : "") + "><span>Solo yo</span></label>" +
          '<label><input type="radio" name="visibility" value="public"' + (v.visibility === "public" ? " checked" : "") + "><span>Público</span></label>" +
        "</div></div>" +
      '<details class="more"' + (v.source || v.dailyCandidate ? " open" : "") + "><summary>Más detalles</summary><div class=\"form\">" +
        '<div class="field"><label for="f-author">Autor o firma</label><input id="f-author" name="authorName" maxlength="' + L.name + '" value="' + esc(v.authorName) + '"></div>' +
        '<div class="field"><label for="f-source">Obra o fuente (opcional)</label><input id="f-source" name="source" maxlength="' + L.source + '" value="' + esc(v.source) + '"></div>' +
        '<label class="check"><input type="checkbox" name="daily"' + (v.dailyCandidate ? " checked" : "") + ">" +
          '<span>Candidato a Fragmento Diario<br><span class="field__hint">Solo textos públicos de ' + DAILY_MIN + " a " + DAILY_MAX + " caracteres.</span></span></label>" +
      "</div></details>" +
      '<button class="btn btn--primary" type="submit">' + (entry ? "Guardar cambios" : "Guardar escrito") + "</button></form>";
  }

  function syncEntryForm(form) {
    var pub = form.elements.visibility.value === "public";
    var daily = form.elements.daily;
    daily.disabled = !pub;
    if (!pub) daily.checked = false;
  }

  function topicFormHtml() {
    var L = C.ST.LIMITS, D = C.D;
    return '<form class="form" data-form="topic">' +
      '<div class="field"><label for="t-title">Título o pregunta</label><input id="t-title" name="title" maxlength="' + L.topicTitle + '" placeholder="¿Qué quieres conversar?" required></div>' +
      '<div class="field"><label id="t-prompt-label" for="t-prompt">Descripción (opcional)</label>' +
        E.hostHtml({ kind: "topic", profile: "tertulia", id: "t-prompt", labelId: "t-prompt-label", name: "prompt", max: L.topicPrompt, placeholder: "Contexto para abrir la conversación" }) + "</div>" +
      '<div class="field"><label for="t-type">Tipo de conversación</label><select id="t-type" name="type">' + optionsHtml(D.CONV_TYPES, "libre") + "</select></div>" +
      '<div class="field"><label for="t-theme">Categoría temática</label><select id="t-theme" name="theme" required><option value="" selected disabled>Elige una categoría</option>' + optionsHtml(D.CONV_THEMES, "") + "</select></div>" +
      '<div class="field"><label for="t-tags">Etiquetas (hasta ' + FORM_TAGS + ', separadas por coma)</label><input id="t-tags" name="tags"></div>' +
      '<button class="btn btn--primary" type="submit">Abrir tema</button></form>';
  }

  /* Edición de un tema propio (título y descripción) dentro de su plazo. */
  function topicEditFormHtml(t) {
    var L = C.ST.LIMITS;
    return '<form class="form" data-form="topicEdit" data-id="' + C.esc(t.id) + '">' +
      statLine("topic", t.id, true) +
      '<div class="field"><label for="te-title">Título o pregunta</label><input id="te-title" name="title" maxlength="' + L.topicTitle + '" value="' + C.esc(t.title) + '" required></div>' +
      '<div class="field"><label id="te-prompt-label" for="te-prompt">Descripción (opcional)</label>' +
        E.hostHtml({ kind: "topic", profile: "tertulia", id: "te-prompt", labelId: "te-prompt-label", name: "prompt", max: L.topicPrompt, doc: t.promptDoc, text: t.prompt, placeholder: "Contexto para abrir la conversación" }) + "</div>" +
      '<button class="btn btn--primary" type="submit">Guardar cambios</button></form>';
  }

  function resetPanelHtml() {
    return '<form class="form" data-form="reset">' +
      "<p>Se borrarán de este dispositivo tus escritos, borradores, comentarios, temas y guardados. El catálogo de Verba no se toca. No se puede deshacer.</p>" +
      '<button class="btn" type="button" data-act="export">Descargar un respaldo antes</button>' +
      '<label class="check"><input type="checkbox" name="profile"><span>También restablecer perfil, apariencia y preferencias</span></label>' +
      '<div class="field"><label for="r-word">Escribe ' + RESET_WORD + ' para confirmar</label><input id="r-word" name="word" autocomplete="off" autocapitalize="characters"></div>' +
      '<button class="btn btn--primary btn--warn" type="submit" id="r-go" disabled>Restablecer datos locales</button></form>';
  }

  function exportFallbackPanelHtml(json) {
    return '<div class="stack">' +
      '<p class="muted">Este entorno no permite descargar archivos ni copiar automáticamente. Selecciona todo el contenido JSON y guárdalo manualmente en un lugar seguro.</p>' +
      '<div class="field"><label for="export-json-box">Contenido del respaldo (JSON)</label>' +
        '<textarea id="export-json-box" class="textarea--short" rows="8" readonly>' + C.esc(json) + "</textarea></div>" +
      '<button class="btn btn--primary" type="button" data-act="copyBackupJson">Copiar JSON</button>' +
      '<button class="btn" type="button" data-act="selectBackupJson">Seleccionar todo</button>' +
    "</div>";
  }

  V.views = {
    init: function (ctx) { C = ctx; },
    FORM_TAGS: FORM_TAGS,
    RESET_WORD: RESET_WORD,
    cFresh: cFresh,
    tFresh: tFresh,
    setFilter: setFilter,
    allComments: allComments,
    allTopics: allTopics,
    entryById: entryById,
    topicById: topicById,
    sig: sig,
    initials: initials,
    typeOf: typeOf,
    likesOf: likesOf,
    savesOf: savesOf,
    withCount: withCount,
    dailyIssue: dailyIssue,
    chipsHtml: chipsHtml,
    commentDraftKey: commentDraftKey,
    commentForm: commentForm,
    commentsPanel: commentsPanel,
    entryFormHtml: entryFormHtml,
    topicFormHtml: topicFormHtml,
    topicEditFormHtml: topicEditFormHtml,
    commentEditForm: commentEditForm,
    editText: editText,
    resetPanelHtml: resetPanelHtml,
    exportFallbackPanelHtml: exportFallbackPanelHtml,
    syncEntryForm: syncEntryForm,
    captureProfileDraft: captureProfileDraft,
    profileFormHtml: profileFormHtml,
    syncProfilePreview: syncProfilePreview,
    renderFeed: renderFeed,
    renderConvs: renderConvs,
    render: {
      today: renderToday,
      community: renderCommunity,
      tertulia: renderTertulia,
      library: renderLibrary,
      profile: renderProfile,
      settings: renderSettings
    }
  };
})(window);
