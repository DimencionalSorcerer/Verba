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

  var S = {
    view: "today",
    off: 0,            // desplazamiento sobre la lectura de hoy
    filter: "all",     // filtro de Comunidad
    query: "",         // búsqueda de Comunidad
    lib: "saved",      // sub-sección de Biblioteca
    topicId: null,     // tema activo de Tertulia
    replyTo: null,     // id del comentario al que se está respondiendo
    panel: null,       // función que devuelve {title, html} mientras hay un panel abierto
    opener: null       // elemento que abrió el panel (para devolverle el foco)
  };

  var uid = 0;

  /* ---------- Utilidades ---------- */

  function $(sel) { return document.querySelector(sel); }
  function applyTheme(theme) {
    var next = ST.setTheme(theme);
    document.documentElement.setAttribute("data-theme", next);
    return next;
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
      .filter(function (e) { return e.visibility === "public" && e.dailyCandidate && e.dailyStatus !== "none"; })
      .sort(function (a, b) { return hash(a.id) - hash(b.id); });
  }

  function currentDaily() {
    var pool = dailyPool();
    return pool[(((dayNumber() + S.off) % pool.length) + pool.length) % pool.length];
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
        actBtn("comments", e.id, "Comentarios (" + n + ")");
      if (ST.hasEntry(e.id)) foot += actBtn("edit", e.id, "Editar") + actBtn("del", e.id, "Eliminar", " btn--danger");
      foot += "</div>";
    }

    return '<article class="post surface">' +
      '<div class="post__head"><span class="badge badge--quiet">' + esc(KINDS[e.kind]) + "</span><span>" + statusBadges(e) + "</span></div>" +
      (e.title ? '<h3 class="post__title">' + esc(e.title) + "</h3>" : "") +
      '<p class="post__text">' + esc(e.text) + "</p>" +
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
      (closed ? '<p class="muted">Este tema está cerrado.</p>' : commentForm(type, targetId, null, "Escribe un comentario"));
  }

  /* ---------- Vistas ---------- */

  function renderToday() {
    var e = currentDaily();
    var saved = ST.isSaved(e.id);
    var n = commentsFor("entry", e.id).length;
    var sub = [e.title, e.source, sharedBy(e)].filter(Boolean).join(" · ");
    var date = S.off === 0
      ? "Hoy, " + new Date().toLocaleDateString("es-DO", { weekday: "long", day: "numeric", month: "long" })
      : "Navegando";

    $("#view-today").innerHTML =
      '<div class="today">' +
        '<div class="today__meta"><span>' + esc(date) + "</span><span>" + esc(KINDS[e.kind]) + "</span></div>" +
        '<div class="today__body"><blockquote class="quote" style="font-size:' + fontSize(e.text.length) + 'px">' + esc(e.text) + "</blockquote></div>" +
        '<div class="byline"><b>' + esc(e.authorName) + "</b>" + (sub ? "<span>" + esc(sub) + "</span>" : "") + "</div>" +
        '<div class="actions">' +
          '<button class="btn" data-act="prev">‹ Anterior</button>' +
          '<button class="btn' + (saved ? " btn--on" : "") + '" data-act="save" data-id="' + esc(e.id) + '">' + (saved ? "♥ Guardada" : "♡ Guardar") + "</button>" +
          '<button class="btn" data-act="copy" data-id="' + esc(e.id) + '">Copiar</button>' +
          '<button class="btn" data-act="next">Siguiente ›</button>' +
        "</div>" +
        '<div class="row center">' + actBtn("comments", e.id, "Comentarios (" + n + ")") + actBtn("propose", "", "Proponer un texto mío") + "</div>" +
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
          '<input id="search" type="search" class="grow" placeholder="Buscar por texto o autor" value="' + esc(S.query) + '">' +
          '<button class="btn btn--sm" data-act="publish">Publicar</button></div>' +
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
function themePickerHtml() {
    var cur = ST.theme();
    var themes = [["dark", "Nocturno"], ["oled", "OLED"], ["sepia", "Papel cálido"]];
    return '<div class="surface stack"><h3>Apariencia</h3>' +
      '<div class="chips" role="group" aria-label="Tema visual">' +
      themes.map(function (it) {
        return '<button class="chip" data-act="setTheme" data-id="' + it[0] + '" aria-pressed="' + (it[0] === cur) + '">' + esc(it[1]) + "</button>";
      }).join("") +
      "</div></div>";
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
  

  function renderSettings() {
     $("#view-settings").innerHTML =
      '<div class="stack">' +
      '<div class="surface stack"><h3>Firma de autor</h3>' +
      '<p class="muted">Este nombre aparecerá cuando publiques nuevos escritos o comentarios.</p>' +
      '<input class="input" id="inp-signature" type="text" maxlength="40" value="' + esc(ST.signature()) + '" placeholder="Tu nombre o seudónimo">' +
      '<button class="btn btn--primary" data-act="saveSignature">Guardar firma</button></div>' +
      '<div class="surface stack"><h3>Ubicación voluntaria</h3>' +
      '<p class="muted">Opcional. Permite participar en el reconocimiento local y nacional sin compartir datos exactos.</p>' +
      '<select class="input" id="inp-location">' +
      ["", "República Dominicana", "Argentina", "Bolivia", "Chile", "Colombia", "Costa Rica", "Cuba", "Ecuador", "El Salvador", "España", "Estados Unidos", "Guatemala", "Honduras", "México", "Nicaragua", "Panamá", "Paraguay", "Perú", "Puerto Rico", "Uruguay", "Venezuela", "Otro país"].map(function (c) {
        return '<option value="' + esc(c) + '"' + (ST.location() === c ? " selected" : "") + ">" + esc(c || "Prefiero no compartir mi país") + "</option>";
      }).join("") +
      '</select>' +
      '<button class="btn btn--primary" data-act="saveLocation">Guardar ubicación</button></div>' +
       themePickerHtml() +
      '<div class="surface stack"><h3>Respaldo</h3>' +
      '<p class="muted">Guarda tus escritos, comentarios, temas y guardados en un archivo .json. Al importarlo, se suma a lo que ya tienes en este dispositivo.</p>' +
      '<button class="btn btn--primary" data-act="export">Exportar respaldo</button>' +
      '<button class="btn" data-act="import">Importar respaldo</button></div>' +
      '</div>';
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
    $("#panel").hidden = true;
    RENDER[S.view]();
    if (S.opener && document.body.contains(S.opener)) S.opener.focus();
  }

  function commentsPanel(entryId) {
    var e = entryById(entryId);
    if (!e) return { title: "Comentarios", html: '<p class="empty">Esta lectura ya no existe.</p>' };
    return { title: "Comentarios", html: entryCard(e, { bare: true }) + threadHtml("entry", e.id, false) };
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
    toast("Respaldo exportado");
  }

  var ACT = {
    setTheme: function (theme) {
      applyTheme(theme);
      refresh();
      toast("Tema actualizado");
    },
    saveSignature: function () {
      var input = $("#inp-signature");
      if (!input) return;
      ST.setSignature(input.value);
      refresh();
      toast("Firma guardada");
    },
    saveLocation: function () {
      var input = $("#inp-location");
      if (!input) return;
      ST.setLocation(input.value);
      refresh();
      toast("Ubicación guardada");
    },
    prev: function () { S.off--; renderToday(); },
    next: function () { S.off++; renderToday(); },
    save: function (id) { ST.toggleSaved(id); refresh(); },
    copy: function (id) { var e = entryById(id); if (e) copyText(e.text + "\n— " + sig(e)); },
    comments: function (id) { openPanel(function () { return commentsPanel(id); }); },
    propose: function () { openEntryForm(null, { visibility: "public", daily: true }); },
    newEntry: function () { openEntryForm(null, { visibility: "private" }); },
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
    if (ev.target.name === "visibility" && ev.target.form) syncEntryForm(ev.target.form);
  });

  document.addEventListener("input", function (ev) {
    if (ev.target.id === "search") { S.query = ev.target.value; renderFeed(); }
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
  });

  /* ---------- Inicio ---------- */

  ST.onError(function () { toast("No se pudo guardar en este dispositivo"); });
  ST.init(D);
  document.documentElement.setAttribute("data-theme" , ST.theme());
  setView("today");

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }
})();
