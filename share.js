/* ==========================================================================
   Verba · share.js
   Generación de tarjetas de lectura en <canvas> y compartición/descarga.
   Depende de data.js y storage.js; inicializado por app.js vía Verba.share.init().
   ========================================================================== */
(function (root) {
  "use strict";

  var V = (root.Verba = root.Verba || {});
  var C = null;
  var fontsPromise = null;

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
    if (!fontsPromise) {
      var carga = (document.fonts && document.fonts.load)
        ? Promise.all([
            document.fonts.load("600 40px Fraunces"),
            document.fonts.load("400 40px Literata"),
            document.fonts.load('400 30px "Instrument Sans"')
          ]).catch(function () {})
        : Promise.resolve();
      var limite = new Promise(function (ok) { setTimeout(ok, 1500); });
      fontsPromise = Promise.race([carga, limite]);
    }
    return fontsPromise;
  }

  function drawCard(e, styleId, format, scale) {
    var c = SHARE_COLORS[styleId] || SHARE_COLORS.dark;
    var size = SIZES[format] || SIZES.square, W = size[0], H = size[1];
    scale = scale || 1;
    var cv = document.createElement("canvas");
    cv.width = Math.round(W * scale);
    cv.height = Math.round(H * scale);
    var ctx = cv.getContext("2d");
    ctx.scale(scale, scale);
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

  function canvasBlob(cv) {
    return new Promise(function (ok) { cv.toBlob(ok, "image/png"); });
  }

  /* Imagen en tamaño completo; se guarda en caché para no repetirla. */
  function finalBlob() {
    var s = C.S.share, e = s && C.entryById(s.id);
    if (!e) return Promise.resolve(null);
    var key = s.id + "|" + s.style + "|" + s.format;
    if (s.fullKey === key && s.full) return s.full;
    s.fullKey = key;
    s.full = ensureFonts().then(function () {
      return canvasBlob(drawCard(e, s.style, s.format, 1));
    });
    return s.full;
  }

  function updatePreview() {
    var s = C.S.share, e = s && C.entryById(s.id);
    if (!e) return;
    var seq = ++s.seq;
    ensureFonts().then(function () {
      return canvasBlob(drawCard(e, s.style, s.format, 480 / SIZES[s.format][0]));
    }).then(function (blob) {
      if (!blob || C.S.share !== s || seq !== s.seq) return;
      if (s.url && typeof URL !== "undefined" && URL.revokeObjectURL) URL.revokeObjectURL(s.url);
      s.url = (typeof URL !== "undefined" && URL.createObjectURL) ? URL.createObjectURL(blob) : "";
      var img = C.$("#share-img");
      if (img && s.url) img.src = s.url;
      setTimeout(function () { if (C.S.share === s && seq === s.seq) finalBlob(); }, 800);
    });
  }

  function syncChipPressed(act, activeId) {
    var panel = C.$("#panel");
    if (!panel) return;
    Array.prototype.forEach.call(panel.querySelectorAll('[data-act="' + act + '"]'), function (btn) {
      btn.setAttribute("aria-pressed", String(btn.dataset.id === activeId));
    });
  }

  function panelHtml() {
    var s = C.S.share;
    var styles = Object.keys(SHARE_COLORS).map(function (k) { return [k, SHARE_COLORS[k].name]; });
    return '<div class="stack">' +
      '<div class="share-preview"><img id="share-img" alt="Vista previa de la imagen"' + (s.url ? ' src="' + s.url + '"' : "") + "></div>" +
      '<div class="chips nowrap-scroll" role="group" aria-label="Estilo">' + C.chipsHtml(styles, s.style, "shareStyle") + "</div>" +
      '<div class="chips" role="group" aria-label="Formato">' + C.chipsHtml(FORMATS, s.format, "shareFormat") + "</div>" +
      '<button class="btn btn--primary" data-act="shareDo">Compartir</button>' +
      '<button class="btn" data-act="shareSave">Descargar imagen</button></div>';
  }

  function downloadPng(blob) {
    return C.saveBlob(blob, "verba-" + new Date().toISOString().slice(0, 10) + ".png");
  }

  V.share = {
    init: function (ctx) { C = ctx; },
    drawCard: drawCard,
    panelHtml: panelHtml,
    open: function (id) {
      C.S.share = { id: id, style: C.ST.theme(), format: "square", seq: 0, url: "", blob: null };
      C.openPanel(function () { return { title: "Compartir como imagen", html: panelHtml() }; });
      updatePreview();
    },
    setStyle: function (id) {
      if (!C.S.share) return;
      C.S.share.style = id;
      syncChipPressed("shareStyle", id);
      updatePreview();
    },
    setFormat: function (id) {
      if (!C.S.share) return;
      C.S.share.format = id;
      syncChipPressed("shareFormat", id);
      updatePreview();
    },
    save: function () {
      if (!C.S.share) return;
      C.toast("Preparando imagen…");
      finalBlob().then(function (blob) {
        if (!blob) { C.toast("No se pudo generar la imagen"); return; }
        if (downloadPng(blob)) C.toast("Imagen descargada");
        else C.toast("La descarga directa de archivos no está disponible aquí");
      });
    },
    share: function () {
      if (!C.S.share) return;
      var s = C.S.share, e = C.entryById(s.id);
      var bridge = C.nativeBridge();
      C.toast("Preparando imagen…");
      finalBlob().then(function (blob) {
        if (!blob) { C.toast("No se pudo generar la imagen"); return; }
        if (bridge && typeof bridge.shareFile === "function") {
          Promise.resolve(bridge.shareFile({ filename: "verba.png", mime: "image/png", blob: blob, title: "Verba" })).then(
            function (ok) { if (!ok) C.toast("No se pudo compartir la imagen"); },
            function () { C.toast("No se pudo compartir la imagen"); }
          );
          return;
        }
        var canShareFiles = false, file = null;
        try {
          if (typeof File === "function" && typeof navigator !== "undefined" && typeof navigator.share === "function" && typeof navigator.canShare === "function") {
            file = new File([blob], "verba.png", { type: "image/png" });
            canShareFiles = navigator.canShare({ files: [file] });
          }
        } catch (err) {
          canShareFiles = false;
        }
        if (canShareFiles && file) {
          navigator.share({ files: [file], title: "Verba" }).catch(function (err) {
            if (!err || err.name !== "AbortError") {
              if (downloadPng(blob)) {
                C.toast("No se pudo compartir; se descargó la imagen");
              } else if (e) {
                C.writeClipboard(e.text + "\n— " + C.sig(e)).then(function (copied) {
                  C.toast(copied ? "No se pudo compartir la imagen; texto copiado al portapapeles" : "No se pudo compartir ni descargar la imagen");
                });
              } else {
                C.toast("No se pudo compartir ni descargar la imagen");
              }
            }
          });
        } else if (downloadPng(blob)) {
          C.toast("Imagen descargada");
        } else if (e && typeof navigator !== "undefined" && typeof navigator.share === "function") {
          navigator.share({ title: "Verba", text: e.text + "\n— " + C.sig(e) }).then(
            function () { C.toast("Texto compartido"); },
            function (err) { if (!err || err.name !== "AbortError") C.toast("No se pudo compartir"); }
          );
        } else if (e) {
          C.writeClipboard(e.text + "\n— " + C.sig(e)).then(function (copied) {
            C.toast(copied ? "Texto copiado al portapapeles (imagen no descargable aquí)" : "No se pudo compartir ni descargar la imagen");
          });
        } else {
          C.toast("No se pudo compartir ni descargar la imagen");
        }
      });
    },
    dispose: function () {
      if (C && C.S.share) {
        if (C.S.share.url && typeof URL !== "undefined" && URL.revokeObjectURL) URL.revokeObjectURL(C.S.share.url);
        C.S.share = null;
      }
    }
  };
})(window);
