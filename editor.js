/* ==========================================================================
   Verba · editor.js
   Interfaz del editor, compartida por Escritos (perfil "escritos") y Tertulia /
   comentarios (perfil "tertulia"). El motor (Tiptap) vive en
   vendor/verba-editor.js y se carga SOLO cuando aparece un editor en pantalla.

   Cada editor es un anfitrión <div class="vedit"> que nace con un <textarea>
   dentro. Si el motor carga, el textarea se sustituye por el editor (sin saltos:
   el espacio ya está reservado). Si no carga (primera vez sin conexión), el
   textarea sigue funcionando como texto simple y nada se pierde.

   Atributos del anfitrión (los pone hostHtml):
     data-ed        entry | comment | topic
     data-profile   escritos | tertulia
     data-max       tope de caracteres del texto plano
     data-doc       documento inicial (JSON, ya sanitizado)
     data-draft-slot  clave de borrador persistente (verba.v2.drafts); solo Escritos
     data-draft-key   clave de borrador en memoria (comentarios)
   ========================================================================== */
(function (root) {
  "use strict";

  var V = (root.Verba = root.Verba || {});
  var RT = V.richtext;
  var ENGINE_SRC = "vendor/verba-editor.js?v=1";   // sube v si recompilas el bundle (y EDITOR_CACHE en sw.js)
  var SAVE_DELAY = 700;

  var loadPromise = null;
  var registry = [];
  var uid = 0;

  var EMOJIS = ["😀", "😊", "😂", "🥹", "😍", "🤔", "😢", "😮", "🙏", "👏", "👍", "👎", "❤️", "🔥", "✨", "🌹", "📖", "✍️", "💡", "🎭", "🌙", "☀️", "🌧️", "🌊"];

  var ICONS = {
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
    ul: '<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
    ol: '<path d="M10 6h11M10 12h11M10 18h11"/><path d="M4 5.5 5.5 5v4M3.5 14.5c.4-1.1 2.5-1 2.5.3 0 1.1-2.4 1.7-2.5 3.2H6"/>',
    quote: '<path d="M5 17v-4a4 4 0 0 1 4-4"/><path d="M5 13h4v4H5zM14 17v-4a4 4 0 0 1 4-4"/><path d="M14 13h4v4h-4z"/>',
    left: '<path d="M3 6h18M3 10h12M3 14h18M3 18h12"/>',
    center: '<path d="M3 6h18M6 10h12M3 14h18M6 18h12"/>',
    right: '<path d="M3 6h18M9 10h12M3 14h18M9 18h12"/>',
    justify: '<path d="M3 6h18M3 10h18M3 14h18M3 18h18"/>',
    link: '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
    smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>',
    more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>'
  };

  function esc(s) { return RT.esc(s); }
  function svg(name) { return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + ICONS[name] + "</svg>"; }
  function timeLabel(iso) {
    var d = iso ? new Date(iso) : new Date();
    return d.toLocaleTimeString("es-DO", { hour: "numeric", minute: "2-digit" });
  }

  /* ---------- Carga diferida del motor ---------- */

  function load() {
    if (root.VerbaEditorEngine) return Promise.resolve(root.VerbaEditorEngine);
    if (!loadPromise) {
      loadPromise = new Promise(function (ok, bad) {
        var s = document.createElement("script");
        s.src = ENGINE_SRC;
        s.async = true;
        s.onload = function () { root.VerbaEditorEngine ? ok(root.VerbaEditorEngine) : bad(new Error("engine")); };
        s.onerror = function () { bad(new Error("network")); };
        document.head.appendChild(s);
      }).catch(function (e) {
        loadPromise = null;                         // permite reintentar (por ejemplo, al volver la conexión)
        var tag = document.querySelector('script[src^="vendor/verba-editor.js"]');
        if (tag && tag.parentNode) tag.parentNode.removeChild(tag);
        throw e;
      });
    }
    return loadPromise;
  }

  /* ---------- HTML del anfitrión ---------- */

  /* o: { kind, profile, id, labelId, name, max, doc, text, placeholder, draftSlot, draftKey, sticky, rows } */
  function hostHtml(o) {
    var id = o.id || "ed-" + (++uid);
    var doc = o.doc && RT.sanitize(o.doc, o.profile, o.max) ? o.doc : null;
    var text = o.text != null ? o.text : (doc ? RT.toPlainText(doc) : "");
    return '<div class="vedit vedit--' + o.profile + (o.sticky ? " vedit--sticky" : "") + (o.compact ? " vedit--compact" : "") + '"' +
      ' data-ed="' + esc(o.kind) + '" data-profile="' + esc(o.profile) + '" data-max="' + (o.max | 0) + '"' +
      (o.labelId ? ' data-label="' + esc(o.labelId) + '"' : "") +
      ' data-placeholder="' + esc(o.placeholder || "") + '"' +
      (o.draftSlot ? ' data-draft-slot="' + esc(o.draftSlot) + '"' : "") +
      (o.draftKey != null ? ' data-draft-key="' + esc(o.draftKey) + '"' : "") +
      (doc ? ' data-doc="' + esc(JSON.stringify(doc)) + '"' : "") + ">" +
      '<textarea class="vedit__fallback" id="' + esc(id) + '" name="' + esc(o.name || "text") + '"' +
      (o.max > 0 ? ' maxlength="' + (o.max | 0) + '"' : "") +
      ' placeholder="' + esc(o.placeholder || "") + '"' + (o.required ? " required" : "") + ">" + esc(text) + "</textarea></div>";
  }

  /* ---------- Lectura del contenido ---------- */

  /* Devuelve el contenido actual, sanitizado y listo para guardar. */
  function read(host) {
    var rec = host && host.__vedit, max = host ? (parseInt(host.dataset.max, 10) || 0) : 0;
    var profile = host ? host.dataset.profile : "escritos";
    if (rec && rec.ctl) {
      var res = RT.sanitize(rec.ctl.getJSON(), profile, max);
      if (res) return { mode: "rich", doc: res.doc, text: res.text, empty: false, over: false, chars: res.text.length };
      var t = RT.toPlainText(rec.ctl.getJSON());
      return { mode: "rich", doc: null, text: t, empty: !t.trim(), over: max > 0 && t.length > max, chars: t.length };
    }
    var ta = host && host.querySelector("textarea");
    var txt = ta ? ta.value.replace(/\r\n?/g, "\n").trim() : "";
    return { mode: "plain", doc: null, text: txt, empty: !txt, over: max > 0 && txt.length > max, chars: txt.length, blocked: !!(host && host.dataset.blocked) };
  }

  function sigOf(c) { return JSON.stringify(c.doc || RT.textToDoc(c.text)); }

  /* ---------- Borradores persistentes (Escritos) ---------- */

  function titleInput(host) { var f = host.closest("form"); return f && f.elements ? f.elements.title : null; }

  function setState(rec, kind, msg) {
    if (!rec.stateEl) return;
    rec.stateEl.textContent = msg;
    rec.stateEl.className = "vedit__state" + (kind ? " vedit__state--" + kind : "");
  }

  function saveDraft(rec, immediate) {
    var host = rec.host, slot = host.dataset.draftSlot;
    if (!slot || rec.released || rec.dead) return;
    clearTimeout(rec.timer);
    rec.timer = null;
    var ST = V.storage, c = read(host), ti = titleInput(host);
    var title = ti ? ti.value : "";
    var unchanged = sigOf(c) === rec.baseSig && title === rec.baseTitle;
    if (unchanged || (c.empty && !title.trim())) {
      ST.clearDraft(slot);
      setState(rec, "", unchanged && !rec.restored ? "" : "Sin cambios por guardar");
      return;
    }
    if (c.over) { setState(rec, "err", "Supera el límite de caracteres"); return; }
    var ok = ST.setDraft(slot, { doc: c.doc, text: c.text, title: title });
    if (ok) { rec.restored = false; setState(rec, "ok", "Borrador guardado · " + timeLabel()); }
    else setState(rec, "err", "No se pudo guardar el borrador en este dispositivo");
  }

  function scheduleDraft(rec) {
    if (!rec.host.dataset.draftSlot || rec.released) return;
    setState(rec, "", "Guardando borrador…");
    clearTimeout(rec.timer);
    rec.timer = setTimeout(function () { saveDraft(rec); }, SAVE_DELAY);
  }

  function flushAll() {
    registry.forEach(function (rec) { if (rec.timer) saveDraft(rec); });
  }

  /* ---------- Cambios, contadores y estado de la barra ---------- */

  function notify(rec) {
    if (typeof api.onChange === "function") api.onChange(rec.host);
    scheduleDraft(rec);
  }

  function updateCounts(rec) {
    var c = read(rec.host), n = RT.counts(c.text), max = parseInt(rec.host.dataset.max, 10) || 0;
    if (rec.countEl) {
      rec.countEl.textContent = n.words + (n.words === 1 ? " palabra" : " palabras") + " · " + n.chars + (max ? "/" + max : "") + " caracteres";
      rec.countEl.classList.toggle("vedit__count--near", max > 0 && n.chars >= max * 0.9);
    }
    if (rec.surface) rec.surface.classList.toggle("is-empty", !!(rec.ctl && rec.ctl.isEmpty()));
  }

  function syncBar(rec) {
    if (!rec.bar || !rec.ctl) return;
    Array.prototype.forEach.call(rec.host.querySelectorAll("[data-cmd]"), function (b) {
      var cmd = b.dataset.cmd, arg = b.dataset.arg;
      if (cmd === "undo" || cmd === "redo") { b.disabled = !rec.ctl.can(cmd); return; }
      if (cmd === "link") { b.setAttribute("aria-pressed", String(rec.ctl.isActive("link"))); return; }
      if (cmd === "heading" || cmd === "align") {
        var n = arg === "" || arg == null ? 0 : (cmd === "heading" ? parseInt(arg, 10) : arg);
        var on = cmd === "heading" ? (n === 0 ? !rec.ctl.isActive("heading", 2) && !rec.ctl.isActive("heading", 3) : rec.ctl.isActive("heading", n)) : rec.ctl.isActive("align", n);
        b.setAttribute("aria-pressed", String(on));
        return;
      }
      if (cmd === "insert") return;
      b.setAttribute("aria-pressed", String(rec.ctl.isActive(cmd)));
    });
    var hb = rec.host.querySelector('[data-pop="heading"]');
    if (hb) hb.classList.toggle("is-on", rec.ctl.isActive("heading", 2) || rec.ctl.isActive("heading", 3));
  }

  /* ---------- Construcción de la barra ---------- */

  function btn(cmd, label, inner, arg, extra) {
    return '<button type="button" class="vedit__btn' + (extra || "") + '" data-cmd="' + cmd + '"' + (arg != null ? ' data-arg="' + arg + '"' : "") +
      ' aria-label="' + esc(label) + '" title="' + esc(label) + '"' + (/^(undo|redo|insert)$/.test(cmd) ? "" : ' aria-pressed="false"') + ' tabindex="-1">' + inner + "</button>";
  }
  function popBtn(name, label, inner, extra) {
    return '<button type="button" class="vedit__btn' + (extra || "") + '" data-pop="' + name + '" aria-label="' + esc(label) + '" title="' + esc(label) +
      '" aria-haspopup="true" aria-expanded="false" tabindex="-1">' + inner + "</button>";
  }
  function menuItem(cmd, label, arg) {
    return '<button type="button" class="vedit__item" data-cmd="' + cmd + '" data-arg="' + arg + '" aria-pressed="false">' + esc(label) + "</button>";
  }

  function toolbarHtml(profile) {
    var h = btn("undo", "Deshacer", svg("undo")) + btn("redo", "Rehacer", svg("redo")) + '<span class="vedit__sep" aria-hidden="true"></span>' +
      btn("bold", "Negrita", "<b>B</b>") + btn("italic", "Cursiva", "<i>I</i>");
    if (profile === "escritos") {
      h += btn("underline", "Subrayado", "<u>U</u>") + '<span class="vedit__sep" aria-hidden="true"></span>' +
        popBtn("heading", "Encabezados", "Aa") +
        btn("bulletList", "Lista con viñetas", svg("ul")) + btn("orderedList", "Lista numerada", svg("ol")) +
        btn("blockquote", "Cita", svg("quote")) +
        popBtn("align", "Alineación", svg("left"));
    } else {
      h += btn("blockquote", "Cita", svg("quote")) + btn("link", "Enlace", svg("link"), null, "") + popBtn("emoji", "Emojis", svg("smile"));
    }
    return h;
  }

  function popHtml(name) {
    if (name === "heading") {
      return menuItem("heading", "Texto normal", "") + menuItem("heading", "Título", "2") + menuItem("heading", "Subtítulo", "3");
    }
    if (name === "align") {
      return '<div class="vedit__row">' + btn("align", "Alinear a la izquierda", svg("left"), "left") + btn("align", "Centrar", svg("center"), "center") +
        btn("align", "Alinear a la derecha", svg("right"), "right") + btn("align", "Justificar", svg("justify"), "justify") + "</div>";
    }
    if (name === "emoji") {
      return '<div class="vedit__emojis">' + EMOJIS.map(function (e) {
        return '<button type="button" class="vedit__emoji" data-cmd="insert" data-arg="' + esc(e) + '" aria-label="' + esc(e) + '">' + e + "</button>";
      }).join("") + "</div>";
    }
    if (name === "link") {
      /* Sin <form>: ya estamos dentro del formulario de la página (los formularios anidados no existen en HTML). */
      var lid = "lk-" + (++uid);
      return '<div class="vedit__link" role="group" aria-label="Enlace"><label class="sr-only" for="' + lid + '">Dirección del enlace</label>' +
        '<input id="' + lid + '" type="text" inputmode="url" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="https://…">' +
        '<button type="button" class="btn btn--sm" data-link-apply>Aplicar</button><button type="button" class="btn btn--sm" data-link-remove>Quitar</button>' +
        '<p class="vedit__err" role="alert" hidden></p></div>';
    }
    return "";
  }

  function closePop(rec) {
    if (!rec.pop) return;
    var opener = rec.popOpener;
    rec.pop.hidden = true;
    rec.pop.innerHTML = "";
    if (opener) opener.setAttribute("aria-expanded", "false");
    rec.pop = rec.popOpener = null;
  }

  function openPop(rec, name, opener) {
    var same = rec.popOpener === opener;
    closePop(rec);
    if (same) return;
    var pop = rec.popEl;
    pop.innerHTML = popHtml(name);
    pop.dataset.kind = name;
    pop.hidden = false;
    opener.setAttribute("aria-expanded", "true");
    rec.pop = pop;
    rec.popOpener = opener;
    syncBar(rec);
    if (name === "link") {
      var inp = pop.querySelector("input");
      inp.value = rec.ctl.linkHref();
      pop.querySelector("[data-link-remove]").hidden = !rec.ctl.isActive("link");
      inp.focus();
    }
  }

  function applyLink(rec, box) {
    var inp = box.querySelector("input"), err = box.querySelector(".vedit__err");
    var url = RT.safeUrl(inp.value);
    if (!url) {
      err.textContent = "Escribe una dirección válida (https://…, http://… o un correo).";
      err.hidden = false;
      inp.focus();
      return;
    }
    rec.ctl.exec("link", url);
    closePop(rec);
    rec.ctl.focus();
  }

  /* ---------- Montaje ---------- */

  function parseDoc(host) {
    if (!host.dataset.doc) return null;
    try {
      var r = RT.sanitize(JSON.parse(host.dataset.doc), host.dataset.profile, parseInt(host.dataset.max, 10) || 0);
      return r ? r.doc : null;
    } catch (e) { return null; }
  }

  function notice(rec, html) {
    if (!rec.noticeEl) {
      rec.noticeEl = document.createElement("div");
      rec.noticeEl.className = "vedit__notice";
      rec.noticeEl.setAttribute("role", "status");
      rec.host.insertBefore(rec.noticeEl, rec.host.firstChild);
    }
    rec.noticeEl.innerHTML = html;
    rec.noticeEl.hidden = !html;
  }

  /* Modo texto simple: el motor no pudo cargarse (primera vez sin conexión, por ejemplo). */
  function plainMode(rec, initialDoc) {
    var host = rec.host, ta = host.querySelector("textarea");
    host.dataset.state = "plain";
    var msg;
    if (initialDoc) {
      host.dataset.blocked = "1";
      if (ta) ta.readOnly = true;
      msg = "Este texto tiene formato y el editor no se pudo cargar (¿sin conexión?). No se puede editar ahora para no perder el formato.";
    } else {
      msg = "El editor con formato no está disponible sin conexión. Puedes seguir escribiendo en texto simple.";
    }
    notice(rec, esc(msg) + ' <button type="button" class="btn btn--sm btn--text" data-ed-act="retry">Reintentar</button>');
    if (ta && !rec.plainBound) {
      rec.plainBound = true;
      ta.addEventListener("input", function () { notify(rec); });
    }
  }

  function build(rec, engine, initialText, initialDoc) {
    var host = rec.host, ta = host.querySelector("textarea"), profile = host.dataset.profile;
    var max = parseInt(host.dataset.max, 10) || 0;
    var typed = ta ? ta.value : initialText;
    var doc = initialDoc || RT.textToDoc(initialDoc ? "" : typed);
    var restoreDraft = rec.draft;
    if (restoreDraft) doc = restoreDraft.doc || RT.textToDoc(restoreDraft.text);

    if (ta) ta.remove();
    delete host.dataset.blocked;
    if (rec.noticeEl) notice(rec, rec.restored ? rec.bannerHtml : "");

    var wrap = document.createElement("div");
    wrap.className = "vedit__wrap";
    wrap.innerHTML =
      '<div class="vedit__bar" role="toolbar" aria-label="Herramientas de formato">' + toolbarHtml(profile) + "</div>" +
      '<div class="vedit__pop" hidden></div>' +
      '<div class="vedit__surface is-empty" data-placeholder="' + esc(host.dataset.placeholder || "") + '"><div class="vedit__mount"></div></div>' +
      '<div class="vedit__preview post__text rt" hidden></div>' +
      '<div class="vedit__foot"><span class="vedit__count"></span>' +
        (profile === "escritos" ? '<button type="button" class="btn btn--text btn--sm" data-ed-act="preview" aria-pressed="false">Vista previa</button>' : "") +
        '<span class="vedit__state" role="status" aria-live="polite"></span></div>';
    host.appendChild(wrap);

    rec.wrap = wrap;
    rec.bar = wrap.querySelector(".vedit__bar");
    rec.popEl = wrap.querySelector(".vedit__pop");
    rec.surface = wrap.querySelector(".vedit__surface");
    rec.previewEl = wrap.querySelector(".vedit__preview");
    rec.countEl = wrap.querySelector(".vedit__count");
    rec.stateEl = wrap.querySelector(".vedit__state");

    var raf = 0;
    rec.ctl = engine.create({
      element: wrap.querySelector(".vedit__mount"),
      profile: profile,
      content: doc,
      maxChars: max,
      measure: function (node) { return RT.toPlainText(node.toJSON()).length; },
      safeUrl: RT.safeUrl,
      attributes: host.dataset.label ? { "aria-labelledby": host.dataset.label } : { "aria-label": "Contenido" },
      onUpdate: function () { updateCounts(rec); notify(rec); },
      onSelection: function () { if (!raf) raf = requestAnimationFrame(function () { raf = 0; if (!rec.dead) syncBar(rec); }); }
    });

    // Roving tabindex de la barra: una sola parada con Tab, flechas para moverse.
    var first = rec.bar.querySelector(".vedit__btn");
    if (first) first.tabIndex = 0;
    host.dataset.state = "ready";
    if (host.dataset.focus) { delete host.dataset.focus; rec.ctl.focus(); }
    updateCounts(rec);
    syncBar(rec);
    if (restoreDraft) {
      var ti = titleInput(host);
      if (ti && restoreDraft.title != null) ti.value = restoreDraft.title;
    }
  }

  function discardDraft(rec) {
    var host = rec.host, slot = host.dataset.draftSlot;
    if (slot) V.storage.clearDraft(slot);
    var ti = titleInput(host);
    if (ti) ti.value = rec.baseTitle;
    var base = rec.initialDoc || RT.textToDoc(rec.initialText);
    if (rec.ctl) rec.ctl.setContent(base);
    else { var ta = host.querySelector("textarea"); if (ta) ta.value = rec.initialText; }
    rec.restored = false;
    rec.bannerHtml = "";
    notice(rec, "");
    updateCounts(rec);
    setState(rec, "", "Borrador descartado");
    if (typeof api.onChange === "function") api.onChange(host);
  }

  function mount(host) {
    if (host.__vedit) return;
    var rec = host.__vedit = { host: host, ctl: null, timer: null, dead: false, released: false, restored: false };
    registry.push(rec);
    host.dataset.state = "loading";

    var ta = host.querySelector("textarea");
    rec.initialText = ta ? ta.value : "";
    rec.initialDoc = parseDoc(host);
    rec.baseSig = JSON.stringify(rec.initialDoc || RT.textToDoc(rec.initialText));
    var ti = titleInput(host);
    rec.baseTitle = ti ? ti.defaultValue : "";
    if (rec.initialDoc && ta) ta.readOnly = true;      // mientras carga, no se edita texto con formato en plano

    var slot = host.dataset.draftSlot;
    if (slot && V.storage) {
      var d = V.storage.draft(slot);
      if (d) {
        var dsig = JSON.stringify(d.doc || RT.textToDoc(d.text));
        if (dsig !== rec.baseSig || d.title !== rec.baseTitle) {
          rec.draft = d;
          rec.restored = true;
          rec.bannerHtml = "Recuperamos un borrador sin guardar (" + esc(new Date(d.savedAt).toLocaleString("es-DO", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })) + '). ' +
            '<button type="button" class="btn btn--sm btn--text" data-ed-act="discard">Descartar</button>';
          notice(rec, rec.bannerHtml);
          if (ta && !rec.initialDoc) ta.value = d.text;
          if (ti) ti.value = d.title;
        } else {
          V.storage.clearDraft(slot);
        }
      }
    }
    if (ti && slot) {
      rec.titleListener = function () { scheduleDraft(rec); };
      ti.addEventListener("input", rec.titleListener);
    }

    function start() {
      load().then(function (engine) {
        if (rec.dead || !document.body.contains(host)) return;
        build(rec, engine, ta ? ta.value : rec.initialText, rec.initialDoc);
      }, function () {
        if (rec.dead) return;
        plainMode(rec, rec.initialDoc);
      });
    }
    rec.start = start;
    if (host.dataset.focus && ta && !rec.initialDoc) ta.focus();   // escribir ya, aunque el motor aún cargue
    start();
  }

  function dispose(rec) {
    if (rec.timer) saveDraft(rec);
    rec.dead = true;
    clearTimeout(rec.timer);
    var ti = titleInput(rec.host);
    if (ti && rec.titleListener) ti.removeEventListener("input", rec.titleListener);
    if (rec.ctl) { try { rec.ctl.destroy(); } catch (e) { /* ya desmontado */ } rec.ctl = null; }
    registry.splice(registry.indexOf(rec), 1);
  }

  /* Monta los anfitriones nuevos y libera los que ya no están en el documento. */
  function sync() {
    registry.slice().forEach(function (rec) { if (!document.body.contains(rec.host)) dispose(rec); });
    Array.prototype.forEach.call(document.querySelectorAll(".vedit"), function (h) { if (!h.__vedit) mount(h); });
  }

  /* Tras guardar con éxito: el borrador ya no hace falta y no debe reescribirse. */
  function release(host) {
    var rec = host && host.__vedit;
    if (!rec) return;
    rec.released = true;
    clearTimeout(rec.timer);
    rec.timer = null;
    var slot = host.dataset.draftSlot;
    if (slot && V.storage) V.storage.clearDraft(slot);
  }

  /* ---------- Eventos de la interfaz del editor (delegados) ---------- */

  function recOf(el) { var h = el.closest && el.closest(".vedit"); return h && h.__vedit; }

  function onClick(ev) {
    var el = ev.target.closest && ev.target.closest(".vedit [data-cmd], .vedit [data-pop], .vedit [data-ed-act], .vedit [data-link-remove], .vedit [data-link-apply]");
    if (!el) return;
    var rec = recOf(el);
    if (!rec) return;
    if (el.dataset.edAct) {
      var act = el.dataset.edAct;
      if (act === "discard") discardDraft(rec);
      else if (act === "retry") { notice(rec, "Cargando el editor…"); rec.host.dataset.state = "loading"; rec.start(); }
      else if (act === "preview") togglePreview(rec, el);
      return;
    }
    if (!rec.ctl) return;
    if (el.hasAttribute("data-link-apply")) { applyLink(rec, el.closest(".vedit__link")); return; }
    if (el.hasAttribute("data-link-remove")) { rec.ctl.exec("link", ""); closePop(rec); rec.ctl.focus(); return; }
    if (el.dataset.pop) { openPop(rec, el.dataset.pop, el); return; }
    var cmd = el.dataset.cmd, arg = el.dataset.arg;
    if (cmd === "link") { openPop(rec, "link", el); return; }
    if (cmd === "heading") rec.ctl.exec("heading", arg === "" ? 0 : parseInt(arg, 10));
    else if (cmd === "align") rec.ctl.exec("align", arg);
    else if (cmd === "insert") rec.ctl.exec("insert", arg);
    else rec.ctl.exec(cmd);
    if (el.closest(".vedit__pop")) closePop(rec);
    syncBar(rec);
  }

  function togglePreview(rec, button) {
    var on = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", String(on));
    button.textContent = on ? "Seguir editando" : "Vista previa";
    closePop(rec);
    if (on) {
      var c = read(rec.host);
      rec.previewEl.innerHTML = c.doc ? RT.render(c.doc, rec.host.dataset.profile) : '<p class="muted">Aún no hay nada que mostrar.</p>';
    }
    rec.previewEl.hidden = !on;
    rec.bar.hidden = !on ? false : true;
    rec.surface.hidden = on;
  }

  function onKeydown(ev) {
    var rec = recOf(ev.target);
    if (!rec) return;
    if (ev.key === "Escape" && rec.pop) {              // cerrar el menú sin cerrar el panel entero
      ev.stopPropagation();
      ev.preventDefault();
      var op = rec.popOpener;
      closePop(rec);
      if (op) op.focus();
      return;
    }
    if (ev.key === "Enter" && ev.target.closest(".vedit__link")) {      // Enter aplica el enlace, no envía el formulario
      ev.preventDefault();
      ev.stopPropagation();
      if (rec.ctl) applyLink(rec, ev.target.closest(".vedit__link"));
      return;
    }
    if (ev.target.closest(".vedit__bar") && (ev.key === "ArrowRight" || ev.key === "ArrowLeft")) {
      var items = Array.prototype.filter.call(rec.bar.querySelectorAll(".vedit__btn"), function (b) { return !b.disabled; });
      var i = items.indexOf(ev.target);
      if (i < 0) return;
      var n = items[(i + (ev.key === "ArrowRight" ? 1 : items.length - 1)) % items.length];
      items.forEach(function (b) { b.tabIndex = -1; });
      n.tabIndex = 0;
      n.focus();
      ev.preventDefault();
    }
  }

  /* El toque en la barra no debe quitar el foco (ni cerrar el teclado) del editor. */
  function onPointerDown(ev) {
    if (ev.target.closest && ev.target.closest(".vedit__bar, .vedit__pop") && !ev.target.closest("input")) ev.preventDefault();
  }

  function onOutside(ev) {
    registry.forEach(function (rec) {
      if (rec.pop && !rec.host.contains(ev.target)) closePop(rec);
    });
  }

  /* Teclado virtual: deja libre el espacio que ocupa para que nada quede tapado. */
  function trackViewport() {
    var vv = root.visualViewport;
    if (!vv) return;
    function set() {
      var inset = Math.max(0, Math.round(root.innerHeight - vv.height - vv.offsetTop));
      document.documentElement.style.setProperty("--vv-inset", inset > 80 ? inset + "px" : "0px");
    }
    vv.addEventListener("resize", set);
    vv.addEventListener("scroll", set);
    set();
  }

  var started = false;
  function start(container) {
    if (started) return;
    started = true;
    document.addEventListener("click", onClick);
    document.addEventListener("click", onOutside);
    document.addEventListener("keydown", onKeydown, true);     // captura: debe ir antes del Escape del panel
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("visibilitychange", function () { if (document.hidden) flushAll(); });
    root.addEventListener("pagehide", flushAll);
    trackViewport();
    if (typeof MutationObserver === "function" && container) {
      var pending = false;
      new MutationObserver(function () {
        if (pending) return;
        pending = true;
        (root.requestAnimationFrame || root.setTimeout)(function () { pending = false; sync(); });
      }).observe(container, { childList: true, subtree: true });
    }
    sync();
  }

  var api = {
    hostHtml: hostHtml,
    start: start,
    sync: sync,
    read: read,
    release: release,
    load: load,
    onChange: null,
    isRich: function (host) { return !!(host && host.__vedit && host.__vedit.ctl); },
    _registry: registry
  };
  V.editor = api;
})(window);
