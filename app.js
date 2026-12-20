/* ==========================================================================
   Verba · app.js
   Coordinador principal: estado de interfaz, navegación, modales/foco, acciones,
   formularios, persistencia/respaldo y escucha de eventos.
   Depende de data.js, storage.js, share.js y views.js (en ese orden).
   ========================================================================== */
(function (root) {
  "use strict";

  var Verba = (root.Verba = root.Verba || {});
  var D = Verba.data;
  var ST = Verba.storage;
  var SH = Verba.share;
  var E = Verba.editor;
  var V = Verba.views;

  var LOCAL = D.LOCAL_USER_ID;
  var TABS = ["today", "community", "tertulia", "library"];      // barra inferior: exactamente cuatro pestañas
  var VIEWS = TABS.concat(["profile", "settings"]);              // Perfil y Ajustes no tienen pestaña propia

  var S = {
    view: "today",
    off: 0,              // desplazamiento sobre la lectura de hoy
    c: V.cFresh(),       // filtros y orden de Explorar (antes Comunidad; independientes de Tertulia)
    t: V.tFresh(),       // filtros y orden de Tertulia
    lib: "saved",        // sub-sección de Biblioteca (hoy solo guardados)
    pf: "published",     // sub-pestaña de «Tu obra» en el Perfil: published | drafts
    topicId: null,       // tema activo de Tertulia
    replyTo: null,       // id del comentario al que se está respondiendo
    panel: null,         // función que devuelve {title, html} mientras hay un panel abierto
    opener: null,        // elemento que abrió el panel (para devolverle el foco)
    openerInfo: null,    // respaldo para reenfocar si el DOM de la vista se re-renderizó
    confirm: null,       // estado del diálogo de confirmación integrado
    confirmOpener: null,
    confirmOpenerInfo: null,
    commentDrafts: {},   // borradores de comentarios sin enviar por clave type:target:parent
    profileDraft: null,  // borrador sin guardar del formulario de perfil en Ajustes
    share: null,         // estado del panel «Compartir como imagen»
    slide: ""            // dirección de la última navegación en Hoy ("prev" | "next"), solo para la animación
  };

  var searchTimers = { c: null, t: null };
  var pendingExportJson = "";
  var toastTimer = null;

  /* ---------- Utilidades base ---------- */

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

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function norm(s) {
    return String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  function hash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  function toast(msg) {
    var t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2200);
  }

  function writeClipboard(txt) {
    function fallback() {
      var host = activeModalEl() || document.body;
      var prevFocus = document.activeElement;
      var a = document.createElement("textarea");
      a.value = txt;
      a.setAttribute("readonly", "");
      a.style.position = "fixed";
      a.style.opacity = "0";
      host.appendChild(a);
      a.focus();
      a.select();
      if (a.setSelectionRange) a.setSelectionRange(0, a.value.length);
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { /* sin permiso */ }
      host.removeChild(a);
      if (prevFocus && document.body.contains(prevFocus) && host.contains(prevFocus) && typeof prevFocus.focus === "function") {
        prevFocus.focus();
      }
      return Promise.resolve(!!ok);
    }
    if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(txt).then(function () { return true; }, fallback);
    }
    return fallback();
  }

  function copyText(txt) {
    writeClipboard(txt).then(function (ok) {
      toast(ok ? "Copiado" : "No se pudo copiar");
    });
  }

  function clearSearchTimer(key) {
    if (searchTimers[key]) {
      clearTimeout(searchTimers[key]);
      searchTimers[key] = null;
    }
  }

  function scheduleSearch(key, delay, fn) {
    clearSearchTimer(key);
    if (delay <= 0) { fn(); return; }
    searchTimers[key] = setTimeout(function () {
      searchTimers[key] = null;
      fn();
    }, delay);
  }

  /* Frontera de adaptación para entorno navegador / WebView Android / futuro Capacitor. */
  var PLATFORM = {
    isNativeContainer: function () {
      var proto = (typeof location !== "undefined" && location.protocol) || "";
      if (proto === "file:" || proto === "capacitor:" || proto === "ionic:" || proto === "app:") return true;
      var cap = typeof window !== "undefined" ? window.Capacitor : null;
      if (cap && (typeof cap.isNativePlatform === "function" ? cap.isNativePlatform() : !!cap.isNative)) return true;
      if (typeof window !== "undefined" && (window.cordova || window.VerbaNative || window.AndroidInterface || window.Android)) return true;
      var ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
      return /Android/i.test(ua) && /;\s*wv\)/i.test(ua);
    },
    isAndroidWebView: function () {
      if (this.isNativeContainer()) return true;
      var ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
      return /Android/i.test(ua) && /\bwv\b/i.test(ua);
    },
    shouldRegisterSW: function () {
      if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return false;
      if (this.isNativeContainer()) return false;
      var proto = (typeof location !== "undefined" && location.protocol) || "";
      return proto === "https:" || proto === "http:";
    },
    canBlobDownload: function () {
      if (this.isAndroidWebView()) return false;
      if (typeof Blob !== "function" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return false;
      var a = document.createElement("a");
      return "download" in a;
    },
    saveBlob: function (blob, filename) {
      if (!blob || !this.canBlobDownload()) return false;
      var url = "";
      try {
        url = URL.createObjectURL(blob);
        if (!url) return false;
        var a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
        return true;
      } catch (e) {
        if (url) try { URL.revokeObjectURL(url); } catch (err) { /* ignore */ }
        return false;
      }
    },
    exportTextFile: function (opts) {
      var bridge = typeof window !== "undefined" ? window.VerbaNative : null;
      if (bridge && typeof bridge.exportFile === "function") {
        return Promise.resolve(bridge.exportFile(opts)).then(
          function (res) { return res && res.ok ? { ok: true, method: "native" } : { ok: false, method: "native" }; },
          function () { return { ok: false, method: "native" }; }
        );
      }
      if (!this.canBlobDownload()) return Promise.resolve({ ok: false, method: "unsupported" });
      try {
        var blob = new Blob([opts.content], { type: opts.mime || "application/json" });
        var ok = this.saveBlob(blob, opts.filename);
        return Promise.resolve({ ok: ok, method: ok ? "download" : "unsupported" });
      } catch (e) {
        return Promise.resolve({ ok: false, method: "unsupported" });
      }
    }
  };

  /* Inyección de dependencias hacia vistas y compartición de imágenes. */
  V.init({
    D: D,
    ST: ST,
    S: S,
    $: $,
    esc: esc,
    norm: norm,
    hash: hash
  });

  SH.init({
    ST: ST,
    S: S,
    $: $,
    toast: toast,
    sig: V.sig,
    entryById: V.entryById,
    chipsHtml: V.chipsHtml,
    openPanel: openPanel,
    saveBlob: function (blob, name) { return PLATFORM.saveBlob(blob, name); },
    writeClipboard: writeClipboard,
    nativeBridge: function () { return typeof window !== "undefined" ? window.VerbaNative : null; }
  });

  /* ---------- Navegación ---------- */

  function setView(name) {
    clearSearchTimer("c");
    clearSearchTimer("t");
    S.view = name;
    S.replyTo = null;
    S.c.held = null;
    $("#app").setAttribute("data-view", name);
    VIEWS.forEach(function (v) { $("#view-" + v).hidden = v !== name; });
    var inTabs = TABS.indexOf(name) > -1;
    TABS.forEach(function (v) {
      var on = v === name, tab = $("#tab-" + v);
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on || (!inTabs && v === "today") ? 0 : -1;   // en Perfil/Ajustes ninguna pestaña está activa, pero la barra sigue accesible
    });
    syncHeadProfile();
    V.render[name]();
    $(".views").scrollTop = 0;
  }

  /* Emblema de la cabecera: iniciales de la firma; marcado como página actual en Perfil y Ajustes. */
  function syncHeadProfile() {
    var b = $("#headProfile"), i = $("#headProfileInitials");
    if (!b || !i) return;
    i.textContent = V.initials(ST.signature());
    if (S.view === "profile" || S.view === "settings") b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }

  function refresh() {
    syncHeadProfile();
    V.render[S.view]();
    if (S.panel && !S.panelEditing) showPanel(false);   // un editor abierto no se reconstruye: se perdería el cursor y el texto en curso
  }

  /* ---------- Modales, foco y confirmación integrada ---------- */

  function openerDescriptor(el) {
    if (!el || !el.dataset) return { view: S.view };
    return {
      id: el.id || "",
      act: el.dataset.act || "",
      dataId: el.dataset.id || "",
      view: S.view
    };
  }

  function restoreFocus(el, info) {
    if (el && document.body.contains(el) && !el.hidden && !(el.closest && el.closest("[hidden]"))) {
      el.focus();
      return;
    }
    if (info) {
      if (info.id) {
        var byId = $("#" + info.id);
        if (byId && !byId.hidden) { byId.focus(); return; }
      }
      if (info.act) {
        var scope = S.panel ? $("#panel") : $("#view-" + (info.view || S.view));
        if (scope) {
          var matches = scope.querySelectorAll("[data-act]");
          for (var i = 0; i < matches.length; i++) {
            var m = matches[i];
            if (m.dataset.act === info.act && (m.dataset.id || "") === info.dataId) { m.focus(); return; }
          }
        }
      }
    }
    if (S.panel) {
      var pt = $("#panelTitle");
      if (pt) { pt.focus(); return; }
    }
    var tab = $("#tab-" + S.view) || $("#headProfile");
    if (tab) tab.focus();
  }

  function setInactive(el, off) {
    if (!el) return;
    if (off) { el.setAttribute("aria-hidden", "true"); el.inert = true; }
    else { el.removeAttribute("aria-hidden"); el.inert = false; }
  }

  function syncModalState() {
    var app = $("#app"), panelOpen = !!S.panel, confirmOpen = !!S.confirm;
    if (panelOpen || confirmOpen) app.setAttribute("data-panel", "open");
    else app.removeAttribute("data-panel");
    [".app__head", ".views", ".tabs"].forEach(function (sel) {
      setInactive($(sel), panelOpen || confirmOpen);
    });
    setInactive($("#panel"), confirmOpen);
  }

  function focusables(container) {
    if (!container) return [];
    var sel = 'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), summary, [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
    return Array.prototype.filter.call(container.querySelectorAll(sel), function (el) {
      if (el.hidden || (el.closest && el.closest("[hidden]"))) return false;
      var p = el.parentElement;
      while (p && p !== container) {
        if (p.tagName === "DETAILS" && !p.open) {
          if (!(el.tagName === "SUMMARY" && el.parentElement === p)) return false;
        }
        p = p.parentElement;
      }
      return true;
    });
  }

  function activeModalEl() {
    if (S.confirm) return $("#confirm");
    if (S.panel) return $("#panel");
    return null;
  }

  function showPanel(focusTitle) {
    var p = $("#panel");
    if (!S.panel) { p.hidden = true; syncModalState(); return; }
    var keep = p.scrollTop;
    var content = S.panel();
    p.innerHTML = '<div class="panel__head"><h2 id="panelTitle" tabindex="-1">' + esc(content.title) + '</h2>' +
      '<button class="btn btn--sm" data-act="close">Cerrar</button></div>' + content.html;
    p.hidden = false;
    syncModalState();
    Array.prototype.forEach.call(p.querySelectorAll('form[data-form="entry"]'), V.syncEntryForm);
    E.sync();
    p.scrollTop = focusTitle ? 0 : keep;
    if (focusTitle) $("#panelTitle").focus();
  }

  function openPanel(render) {
    if (!S.panel) {
      S.opener = document.activeElement;
      S.openerInfo = openerDescriptor(S.opener);
    }
    S.panel = render;
    showPanel(true);
  }

  function closePanel() {
    var opener = S.opener, info = S.openerInfo;
    S.panel = null;
    S.panelEditing = false;
    S.replyTo = null;
    S.opener = null;
    S.openerInfo = null;
    SH.dispose();
    $("#panel").hidden = true;
    syncModalState();
    syncHeadProfile();
    V.render[S.view]();
    restoreFocus(opener, info);
  }

  function openConfirm(opts) {
    S.confirmOpener = document.activeElement;
    S.confirmOpenerInfo = openerDescriptor(S.confirmOpener);
    S.confirm = opts;
    var c = $("#confirm");
    c.innerHTML =
      '<div class="confirm-box stack">' +
        '<h3 id="confirmTitle">' + esc(opts.title) + "</h3>" +
        '<p id="confirmDesc" class="muted">' + esc(opts.message) + "</p>" +
        '<div class="confirm-box__actions">' +
          '<button class="btn" type="button" id="confirmCancel" data-act="confirmCancel">Cancelar</button>' +
          '<button class="btn btn--warn" type="button" data-act="confirmOk">' + esc(opts.confirmLabel || "Eliminar") + "</button>" +
        "</div>" +
      "</div>";
    c.hidden = false;
    syncModalState();
    $("#confirmCancel").focus();
  }

  function closeConfirm(shouldRestore) {
    var opener = S.confirmOpener, info = S.confirmOpenerInfo;
    S.confirm = null;
    S.confirmOpener = null;
    S.confirmOpenerInfo = null;
    $("#confirm").hidden = true;
    syncModalState();
    if (shouldRestore) restoreFocus(opener, info);
  }

  /* Actualización quirúrgica de botones Me gusta / Guardar sin destruir formularios ni scroll. */
  function syncEntryButtons(id) {
    var e = V.entryById(id);
    if (!e) return;
    var liked = ST.isLiked(id), saved = ST.isSaved(id);
    var lCount = V.likesOf(e), sCount = V.savesOf(e);

    Array.prototype.forEach.call(document.querySelectorAll('[data-act="like"]'), function (b) {
      if (b.dataset.id !== id) return;
      b.classList.toggle("btn--liked", liked);
      b.setAttribute("aria-pressed", String(liked));
      b.textContent = (liked ? "♥ " : "♡ ") + lCount;
    });

    Array.prototype.forEach.call(document.querySelectorAll('[data-act="save"]'), function (b) {
      if (b.dataset.id !== id) return;
      b.setAttribute("aria-pressed", String(saved));
      if (b.classList.contains("iact")) {            // botón de solo icono (Hoy): cambia el estado y la etiqueta, no el contenido
        var lbl = saved ? "Quitar de guardados" : "Guardar";
        b.setAttribute("aria-label", lbl);
        b.title = lbl;
        return;
      }
      if (!b.classList.contains("btn--text")) {
        b.classList.toggle("btn--on", saved);
        b.textContent = saved ? "♥ Guardada" : "♡ Guardar";
      } else if (b.closest && (b.closest(".post--feed") || b.closest("#panel"))) {
        b.textContent = V.withCount(saved ? "Guardado" : "Guardar", sCount);
      } else {
        b.textContent = (saved ? "♥ Guardada" : "♡ Guardar") + (sCount ? " · " + sCount : "");
      }
    });
  }

  function openEntryForm(entry, preset) {
    openPanel(function () {
      return { title: entry ? "Editar escrito" : "Nuevo escrito", html: V.entryFormHtml(entry, preset) };
    });
    S.panelEditing = true;
  }

  /* Estado de edición en vivo: actualiza insignias y avisos, y retira "Editar" cuando vence el plazo.
     Es solo presentación; la regla real se vuelve a comprobar al abrir y al guardar (storage.js). */
  var EDIT_ACT = { entry: "edit", comment: "editComment", topic: "editTopic" };
  function tickEditStatus() {
    Array.prototype.forEach.call(document.querySelectorAll("[data-editstat]"), function (el) {
      var t = V.editText(el.dataset.kind, el.dataset.id, !!el.dataset.verbose);
      if (t.text && el.textContent !== t.text) el.textContent = t.text;
      if (el.dataset.state !== t.state) {
        el.dataset.state = t.state;
        if (t.state === "locked") {
          var sel = '[data-act="' + EDIT_ACT[el.dataset.kind] + '"][data-id="' + String(el.dataset.id).replace(/"/g, '\\"') + '"]';
          Array.prototype.forEach.call(document.querySelectorAll(sel), function (b) { b.hidden = true; });
          if (el.dataset.verbose) toast("El plazo de edición terminó");
        }
      }
    });
  }
  setInterval(tickEditStatus, 15000);

  function failMsg(fallback) {
    var er = ST.lastError();
    tickEditStatus();
    return er && er.message ? er.message : fallback;
  }

  /* ---------- Exportación de respaldo ---------- */

  function downloadBackup() {
    var json = ST.exportJSON();
    var filename = "verba-respaldo-" + new Date().toISOString().slice(0, 10) + ".json";
    PLATFORM.exportTextFile({ filename: filename, mime: "application/json", content: json }).then(function (res) {
      if (res && res.ok) {
        ST.markBackup();
        toast(res.method === "native" ? "Respaldo guardado" : "Respaldo descargado en archivo");
        if (S.view === "settings" && !S.panel) V.render.settings();
        return;
      }
      writeClipboard(json).then(function (copied) {
        if (copied) {
          ST.markBackup();
          toast("Descarga no disponible; respaldo JSON copiado al portapapeles");
          if (S.view === "settings" && !S.panel) V.render.settings();
        } else {
          pendingExportJson = json;
          openPanel(function () {
            return { title: "Respaldo en JSON", html: V.exportFallbackPanelHtml(pendingExportJson) };
          });
          toast("Selecciona y copia el respaldo manualmente");
        }
      });
    });
  }

  /* ---------- Formularios (data-form) ---------- */

  function val(fd, key) { return String(fd.get(key) || "").trim(); }

  function tagList(raw) {
    var list = raw.split(",").map(function (x) { return x.trim(); }).filter(Boolean);
    if (list.length > V.FORM_TAGS) {
      toast("Se guardaron las primeras " + V.FORM_TAGS + " etiquetas");
      list = list.slice(0, V.FORM_TAGS);
    }
    return list;
  }

  var FORMS = {
    entry: function (form, fd) {
      var host = form.querySelector(".vedit");
      var content = E.read(host);
      if (content.blocked) { toast("El editor no está disponible y este escrito tiene formato. Inténtalo con conexión."); return; }
      if (content.over) { toast("El texto supera los " + ST.LIMITS.text + " caracteres"); return; }
      var text = content.text;
      var visibility = val(fd, "visibility") === "public" ? "public" : "private";
      var daily = fd.get("daily") === "on";
      if (!text) { toast("Escribe el texto primero"); return; }
      if (daily) {
        var issue = V.dailyIssue(text, visibility);
        if (issue) { toast(issue); return; }
      }

      var type = val(fd, "type");
      if (!D.WRITING_TYPES.some(function (p) { return p[0] === type; })) {
        toast("Elige el tipo de escrito");
        form.elements.type.focus();
        return;
      }
      var tags = tagList(val(fd, "tags"));
      var id = form.dataset.id;
      var old = id ? ST.entries().filter(function (x) { return x.id === id; })[0] : null;
      var fields = {
        kind: old && V.typeOf(old) === type ? old.kind : (D.TYPE_KIND[type] || "reflection"),
        type: type, genres: fd.getAll("genres"), themes: fd.getAll("themes"),
        title: val(fd, "title"), text: text, doc: content.doc,
        authorName: val(fd, "authorName") || "Tú", source: val(fd, "source"), tags: tags,
        visibility: visibility, dailyCandidate: daily,
        dailyStatus: daily ? (old && old.dailyStatus === "featured" ? "featured" : "candidate") : "none"
      };

      var saved = id ? ST.updateEntry(id, fields) : ST.addEntry(fields);
      if (!saved) { toast(failMsg("No se pudo guardar el escrito")); return; }   // el panel y el texto siguen abiertos
      E.release(host);
      ST.setSignature(fields.authorName);
      closePanel();
      toast(id ? "Cambios guardados" : daily ? "Guardado. Ya entra en la rotación de Hoy" : visibility === "public" ? "Publicado en Explorar" : "Guardado en tus borradores");
    },

    comment: function (form, fd) {
      var host = form.querySelector(".vedit"), content = E.read(host);
      if (content.over) { toast("El comentario supera los " + ST.LIMITS.comment + " caracteres"); return; }
      if (content.empty) { toast("Escribe el comentario primero"); return; }
      var c = ST.addComment({
        targetType: form.dataset.type, targetId: form.dataset.target,
        parentId: form.dataset.parent || null, authorName: ST.signature(), text: content.text, doc: content.doc
      });
      if (!c) { toast(failMsg("No se pudo publicar el comentario")); return; }
      E.release(host);
      delete S.commentDrafts[V.commentDraftKey(form.dataset.type, form.dataset.target, form.dataset.parent)];
      S.replyTo = null;
      refresh();
      toast("Comentario publicado");
    },

    commentEdit: function (form) {
      var host = form.querySelector(".vedit"), content = E.read(host);
      if (content.over) { toast("El comentario supera los " + ST.LIMITS.comment + " caracteres"); return; }
      if (content.empty) { toast("El comentario no puede quedar vacío"); return; }
      if (!ST.updateComment(form.dataset.id, { text: content.text, doc: content.doc })) { toast(failMsg("No se pudo guardar el comentario")); return; }
      E.release(host);
      refresh();
      toast("Comentario actualizado");
    },

    topicEdit: function (form, fd) {
      var host = form.querySelector(".vedit"), content = E.read(host), title = val(fd, "title");
      if (!title) { toast("Escribe el título primero"); return; }
      if (content.over) { toast("La descripción supera los " + ST.LIMITS.topicPrompt + " caracteres"); return; }
      if (!ST.updateTopic(form.dataset.id, { title: title, prompt: content.text, promptDoc: content.doc })) { toast(failMsg("No se pudo guardar el tema")); return; }
      E.release(host);
      closePanel();
      toast("Tema actualizado");
    },

    topic: function (form, fd) {
      var title = val(fd, "title");
      var pHost = form.querySelector(".vedit"), pContent = E.read(pHost);
      if (pContent.over) { toast("La descripción supera los " + ST.LIMITS.topicPrompt + " caracteres"); return; }
      if (!title) { toast("Escribe el tema primero"); return; }
      if (!val(fd, "theme")) { toast("Elige una categoría temática"); form.elements.theme.focus(); return; }
      var t = ST.addTopic({
        title: title, prompt: pContent.text, promptDoc: pContent.doc, tags: tagList(val(fd, "tags")),
        type: val(fd, "type"), theme: val(fd, "theme"),
        authorName: ST.signature(), visibility: "public", entryIds: []
      });
      if (!t) { toast(failMsg("No se pudo crear el tema")); return; }
      S.topicId = t.id;
      closePanel();
      setView("tertulia");
      toast("Tema abierto");
    },

    profile: function (form, fd) {
      var handle = ST.normalizeHandle(val(fd, "handle"));
      if (!ST.isValidHandle(handle)) { toast("El identificador necesita al menos 3 caracteres"); form.elements.handle.focus(); return; }
      if (!ST.setProfile({ signature: val(fd, "signature"), handle: handle, bio: val(fd, "bio"), location: val(fd, "location") })) {
        toast("No se pudo guardar el perfil");
        return;
      }
      S.profileDraft = null;
      closePanel();                       // vuelve al Perfil ya actualizado
      toast("Perfil guardado");
    },

    reset: function (form, fd) {
      if (val(fd, "word").toUpperCase() !== V.RESET_WORD) { toast("Escribe " + V.RESET_WORD + " para confirmar"); return; }
      clearSearchTimer("c");
      clearSearchTimer("t");
      ST.resetLocal({ profile: fd.get("profile") === "on" });
      S.off = 0; S.topicId = null; S.replyTo = null; S.lib = "saved"; S.pf = "published"; S.c = V.cFresh(); S.t = V.tFresh();
      S.commentDrafts = {}; S.profileDraft = null;
      applyTheme(ST.theme());
      applyReading();
      closePanel();
      toast("Datos locales restablecidos");
    }
  };

  /* ---------- Acciones (data-act) ---------- */

  function holdFeed() { if (S.view === "community") S.c.held = S.c.last.slice(); }

  var ACT = {
    setTheme: function (theme) { applyTheme(theme); refresh(); toast("Tema actualizado"); },
    prev: function () { S.off--; S.slide = "prev"; V.render.today(); },
    next: function () { S.off++; S.slide = "next"; V.render.today(); },
    save: function (id) {
      holdFeed();
      ST.toggleSaved(id);
      if (!S.panel && S.view === "library" && S.lib === "saved") V.render.library();
      else syncEntryButtons(id);
    },
    like: function (id) { holdFeed(); ST.toggleLiked(id); syncEntryButtons(id); },
    copy: function (id) { var e = V.entryById(id); if (e) copyText(e.text + "\n— " + V.sig(e)); },
    comments: function (id) { openPanel(function () { return V.commentsPanel(id); }); },
    propose: function () { openEntryForm(null, { visibility: "public", daily: true }); },
    newEntry: function () { openEntryForm(null, { visibility: ST.prefs().defaultVisibility }); },
    goToday: function () { setView("today"); },
    openProfile: function () { setView("profile"); },
    goProfile: function () { setView("profile"); },
    openSettings: function () { setView("settings"); },
    pfTab: function (id) {
      S.pf = id === "drafts" ? "drafts" : "published";
      V.render.profile();
      var b = document.querySelector('#view-profile [data-act="pfTab"][data-id="' + S.pf + '"]');
      if (b) b.focus();
    },
    editProfile: function () {
      S.profileDraft = null;
      openPanel(function () { return { title: "Editar perfil", html: V.profileFormHtml() }; });
      S.panelEditing = true;              // el formulario no se reconstruye mientras se escribe
    },
    readEntry: function (id) {
      openPanel(function () {
        var p = V.commentsPanel(id);
        p.title = "Tu escrito";
        return p;
      });
    },
    setPref: function (id) {
      var p = String(id).split(":"), o = {};
      o[p[0]] = p[1];
      ST.setPrefs(o);
      applyReading();
      if (p[0] === "dailyFreq") { S.off = 0; toast("Hoy cambiará " + p[1] + (p[1] === "1" ? " vez" : " veces") + " al día"); }
      refresh();
    },
    shareImage: function (id) { SH.open(id); },
    shareStyle: function (id) { SH.setStyle(id); },
    shareFormat: function (id) { SH.setFormat(id); },
    shareSave: function () { SH.save(); },
    shareDo: function () { SH.share(); },
    account: function () { toast("La sincronización llega en la Etapa 2. Mientras tanto, tu respaldo .json protege tus datos."); },
    unblock: function (id) { ST.unblock(id); refresh(); toast("Quitado de la lista"); },
    resetData: function () { openPanel(function () { return { title: "Restablecer datos locales", html: V.resetPanelHtml() }; }); },
    publish: function () { openEntryForm(null, { visibility: "public" }); },
    edit: function (id) {
      var e = ST.entries().filter(function (x) { return x.id === id; })[0];
      if (!e) return;
      var st = ST.editStatus("entry", id);
      if (st && st.state === "locked") { toast("El plazo de edición terminó: este escrito es de solo lectura"); refresh(); return; }
      openEntryForm(e);
    },
    editTopic: function (id) {
      var t = V.topicById(id);
      if (!t) return;
      var st = ST.editStatus("topic", id);
      if (st && st.state === "locked") { toast("El plazo de edición terminó: este tema es de solo lectura"); refresh(); return; }
      openPanel(function () { return { title: "Editar tema", html: V.topicEditFormHtml(t) }; });
      S.panelEditing = true;
    },
    editComment: function (id, btn) {
      var c = V.allComments().filter(function (x) { return x.id === id; })[0];
      var st = ST.editStatus("comment", id);
      if (!c || !btn) return;
      if (st && st.state === "locked") { toast("El plazo de edición terminó"); refresh(); return; }
      var li = btn.closest(".comment");
      if (!li || li.querySelector(".reply-form--edit")) return;
      var body = li.querySelector("[data-comment-body]");
      if (!body) return;
      var wrap = document.createElement("div");
      wrap.innerHTML = V.commentEditForm(c);
      var f = wrap.firstElementChild;
      body.hidden = true;
      body.parentNode.insertBefore(f, body.nextSibling);
      f.querySelector(".vedit").dataset.focus = "1";
      E.sync();
    },
    cancelEditComment: function (id, btn) {
      var f = btn && btn.closest("form");
      var li = f && f.closest(".comment");
      if (!li) return;
      var body = li.querySelector("[data-comment-body]");
      f.remove();
      if (body) body.hidden = false;
      var again = li.querySelector('[data-act="editComment"]');
      if (again) again.focus();
    },
    del: function (id) {
      openConfirm({
        title: "Eliminar escrito",
        message: "¿Eliminar este escrito? También se borrarán sus comentarios.",
        confirmLabel: "Eliminar",
        onConfirm: function () {
          ST.deleteEntry(id);
          refresh();
          toast("Eliminado");
          restoreFocus(null, { view: S.view });
        }
      });
    },
    close: closePanel,
    confirmCancel: function () { closeConfirm(true); },
    confirmOk: function () {
      var fn = S.confirm && S.confirm.onConfirm;
      closeConfirm(false);
      if (fn) fn();
    },
    reply: function (id, btn) {
      var container = btn && btn.closest ? btn.closest(".thread") : null;
      var commentEl = btn && btn.closest ? btn.closest(".comment") : null;
      if (!container || !commentEl) { S.replyTo = S.replyTo === id ? null : id; refresh(); return; }
      var rootForm = container.parentElement && container.parentElement.querySelector('form[data-form="comment"][data-parent=""]');
      var type = rootForm ? rootForm.dataset.type : (S.panel ? "entry" : "topic");
      var targetId = rootForm ? rootForm.dataset.target : S.topicId;
      var existing = container.querySelector(".comment > form.reply-form");
      if (existing) existing.remove();
      if (S.replyTo === id) { S.replyTo = null; return; }
      S.replyTo = id;
      var firstKid = commentEl.querySelector(".comment--reply");
      var wrap = document.createElement("div");
      wrap.innerHTML = V.commentForm(type, targetId, id, "Tu respuesta");
      var formEl = wrap.firstElementChild;
      commentEl.insertBefore(formEl, firstKid || null);
      formEl.querySelector(".vedit").dataset.focus = "1";
      E.sync();
    },
    delComment: function (id) {
      var c = V.allComments().filter(function (x) { return x.id === id; })[0];
      openConfirm({
        title: "Eliminar comentario",
        message: "¿Eliminar este comentario y sus respuestas?",
        confirmLabel: "Eliminar",
        onConfirm: function () {
          if (S.replyTo === id) S.replyTo = null;
          if (c) delete S.commentDrafts[V.commentDraftKey(c.targetType, c.targetId, id)];
          ST.deleteComment(id);
          refresh();
          toast("Comentario eliminado");
          if (S.panel) { var pt = $("#panelTitle"); if (pt) pt.focus(); }
          else if (S.view === "tertulia" && S.topicId) {
            var back = $('#view-tertulia [data-act="backTopics"]');
            if (back) back.focus(); else restoreFocus(null, { view: S.view });
          }
          else restoreFocus(null, { view: S.view });
        }
      });
    },
    cf: function (id) { clearSearchTimer("c"); S.c.held = null; V.setFilter(S.c, id); V.render.community(); },
    cToggle: function () { S.c.open = !S.c.open; V.render.community(); },
    cClear: function () { clearSearchTimer("c"); var f = V.cFresh(); f.order = S.c.order; f.open = S.c.open; S.c = f; V.render.community(); },
    tf: function (id) { clearSearchTimer("t"); V.setFilter(S.t, id); V.render.tertulia(); },
    tToggle: function () { S.t.open = !S.t.open; V.render.tertulia(); },
    tClear: function () { clearSearchTimer("t"); var f = V.tFresh(); f.order = S.t.order; f.open = S.t.open; S.t = f; V.render.tertulia(); },
    backTopics: function () { clearSearchTimer("t"); S.topicId = null; S.replyTo = null; V.render.tertulia(); $(".views").scrollTop = 0; },
    replyTopic: function (id) { S.topicId = id; S.replyTo = null; V.render.tertulia(); ACT.focusReply(); },
    focusReply: function () {
      var form = document.querySelector("#view-tertulia .thread ~ .reply-form");
      var host = form && form.querySelector(".vedit");
      if (!host) return;
      host.dataset.focus = "1";                       // el editor toma el foco en cuanto está listo
      E.sync();
      var box = host.querySelector("textarea");       // mientras carga, el textarea de respaldo
      if (box) box.focus();
      host.scrollIntoView({ block: "center" });
    },
    resolveTopic: function (id) {
      var t = V.topicById(id);
      if (t && ST.setTopicResolved(id, !t.resolved)) {
        V.render.tertulia();
        toast(t.resolved ? "Pregunta reabierta" : "Marcada como resuelta");
      }
    },
    lib: function (id) { S.lib = id; V.render.library(); },
    pickTopic: function (id) { clearSearchTimer("t"); S.topicId = id; S.replyTo = null; V.render.tertulia(); $(".views").scrollTop = 0; },
    randomTopic: function () {
      var open = V.allTopics().filter(function (t) { return t.status === "open" && t.id !== S.topicId; });
      if (!open.length) { toast("No hay otros temas abiertos. Añade uno nuevo."); return; }
      ACT.pickTopic(open[Math.floor(Math.random() * open.length)].id);
    },
    newTopic: function () { openPanel(function () { return { title: "Nuevo tema", html: V.topicFormHtml() }; }); },
    export: downloadBackup,
    copyBackupJson: function () {
      var box = $("#export-json-box");
      var txt = box ? box.value : pendingExportJson;
      writeClipboard(txt).then(function (ok) {
        if (ok) {
          ST.markBackup();
          toast("Respaldo JSON copiado al portapapeles");
        } else {
          toast("No se pudo copiar; usa Seleccionar todo y copia manualmente");
        }
      });
    },
    selectBackupJson: function () {
      var box = $("#export-json-box");
      if (!box) return;
      box.focus();
      if (box.select) box.select();
      if (box.setSelectionRange) box.setSelectionRange(0, box.value.length);
    },
    import: function () { $("#importFile").click(); }
  };

  /* ---------- Eventos ---------- */

  document.addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-act]");
    if (b && ACT[b.dataset.act]) ACT[b.dataset.act](b.dataset.id, b);
  });

  /* Hoy: deslizar la tarjeta horizontalmente cambia de lectura. No actúa sobre botones, enlaces ni
     campos, ni cuando hay texto seleccionado, y el desplazamiento vertical sigue siendo del navegador. */
  (function () {
    var host = $("#view-today"), start = null, MIN = 56;
    function interactive(t) { return !!(t.closest && t.closest("a, button, input, textarea, select, summary, [contenteditable]")); }
    host.addEventListener("touchstart", function (ev) {
      var t = ev.target;
      if (ev.touches.length !== 1 || !t.closest || !t.closest("[data-swipe]") || interactive(t)) { start = null; return; }
      start = { x: ev.touches[0].clientX, y: ev.touches[0].clientY, t: Date.now() };
    }, { passive: true });
    host.addEventListener("touchend", function (ev) {
      var s = start;
      start = null;
      if (!s || S.view !== "today" || S.panel) return;
      var sel = window.getSelection && window.getSelection();
      if (sel && String(sel).length) return;
      var c = ev.changedTouches[0], dx = c.clientX - s.x, dy = c.clientY - s.y;
      if (Math.abs(dx) < MIN || Math.abs(dx) < Math.abs(dy) * 1.5 || Date.now() - s.t > 800) return;
      ACT[dx < 0 ? "next" : "prev"]();
    }, { passive: true });
    host.addEventListener("touchcancel", function () { start = null; }, { passive: true });
  })();

  document.addEventListener("submit", function (ev) {
    var f = ev.target.closest("form[data-form]");
    if (!f) return;
    ev.preventDefault();
    FORMS[f.dataset.form](f, new FormData(f));
  });

  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (t.name === "visibility" && t.form) V.syncEntryForm(t.form);
    if (t.type === "checkbox" && t.closest && t.closest(".pickset")) {
      var boxes = t.closest(".pickset").querySelectorAll("input:checked");
      if (boxes.length > ST.LIMITS.pick) { t.checked = false; toast("Máximo " + ST.LIMITS.pick + " opciones"); }
    }
    if (t.dataset && t.dataset.pref) {
      var o = {};
      o[t.dataset.pref] = t.checked;
      ST.setPrivacy(o);
      toast("Preferencia guardada");
    }
    if (t.form && t.form.dataset && t.form.dataset.form === "profile") V.captureProfileDraft(t.form);
  });

  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (t.id === "search") {
      S.c.q = t.value;
      S.c.held = null;
      scheduleSearch("c", t.value === "" ? 0 : 140, function () {
        if (S.view === "community") V.renderFeed();
      });
    } else if (t.id === "tsearch") {
      S.t.q = t.value;
      scheduleSearch("t", t.value === "" ? 0 : 140, function () {
        if (S.view === "tertulia" && !S.topicId) V.renderConvs();
      });
    } else if (t.id === "inp-bio") {
      $("#bio-count").textContent = t.value.length + "/" + ST.LIMITS.bio;
    } else if (t.id === "inp-handle") {
      var n = ST.normalizeHandle(t.value);
      if (n !== t.value) t.value = n;
      V.syncProfilePreview();
    } else if (t.id === "inp-signature") {
      V.syncProfilePreview();
    } else if (t.id === "r-word") {
      $("#r-go").disabled = t.value.trim().toUpperCase() !== V.RESET_WORD;
    }

    if (t.form && t.form.dataset && t.form.dataset.form === "comment" && t.name === "text") {
      var ck = V.commentDraftKey(t.form.dataset.type, t.form.dataset.target, t.form.dataset.parent);
      if (t.value) S.commentDrafts[ck] = t.value;
      else delete S.commentDrafts[ck];
    } else if (t.form && t.form.dataset && t.form.dataset.form === "profile") {
      V.captureProfileDraft(t.form);
    }
  });

  document.addEventListener("keydown", function (ev) {
    var modal = activeModalEl();
    if (!modal) return;
    if (ev.key === "Escape") {
      ev.preventDefault();
      if (S.confirm) closeConfirm(true);
      else if (S.panel) closePanel();
      return;
    }
    if (ev.key === "Tab") {
      var list = focusables(modal);
      if (!list.length) { ev.preventDefault(); return; }
      var first = list[0], last = list[list.length - 1], cur = document.activeElement;
      var idx = list.indexOf(cur);
      if (ev.shiftKey) {
        if (idx <= 0 || !modal.contains(cur)) { ev.preventDefault(); last.focus(); }
      } else {
        if (idx === -1 || cur === last || !modal.contains(cur)) { ev.preventDefault(); first.focus(); }
      }
    }
  });

  document.addEventListener("focusin", function (ev) {
    var modal = activeModalEl();
    if (!modal || modal.contains(ev.target)) return;
    var list = focusables(modal);
    if (list.length) list[0].focus();
  });

  $(".tabs").addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-view]");
    if (b) setView(b.dataset.view);
  });

  $(".tabs").addEventListener("keydown", function (ev) {
    if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
    var cur = ev.target.closest && ev.target.closest("[data-view]");
    var at = TABS.indexOf(cur ? cur.dataset.view : S.view);
    if (at < 0) return;
    var i = at + (ev.key === "ArrowRight" ? 1 : -1);
    var next = TABS[(i + TABS.length) % TABS.length];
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
        document.documentElement.setAttribute("data-theme", ST.theme());
        syncThemeColor();
        applyReading();
        toast("Importado: " + r.entries + " escritos, " + r.comments + " comentarios, " + r.topics + " temas, " + r.saved + " guardados" + (r.theme ? " · tema restaurado" : ""));
      } catch (err) {
        toast(err.message);
      }
      refresh();
    }, function () { toast("No se pudo leer el archivo"); }).then(function () { input.value = ""; });
  });

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && S.view === "today" && S.off === 0 && !S.panel) V.render.today();
  });

  /* ---------- Inicio ---------- */

  /* Borradores de comentarios en memoria (como antes), ahora desde el editor. */
  E.onChange = function (host) {
    var key = host.dataset.draftKey;
    if (key == null) return;
    var c = E.read(host);
    if (c.empty) delete S.commentDrafts[key];
    else S.commentDrafts[key] = c.doc ? JSON.stringify(c.doc) : c.text;
  };

  ST.onError(function () { toast("No se pudo guardar en este dispositivo"); });
  ST.init(D);
  document.documentElement.setAttribute("data-theme", ST.theme());
  syncThemeColor();
  applyReading();
  syncHeadProfile();
  setView("today");
  E.start($("#app"));
  document.addEventListener("visibilitychange", function () { if (!document.hidden) tickEditStatus(); });

  Verba.app = {
    setView: setView,
    refresh: refresh,
    openPanel: openPanel,
    closePanel: closePanel,
    toast: toast,
    platform: PLATFORM
  };

  if (PLATFORM.shouldRegisterSW()) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }
})(window);
