/* ==========================================================================
   Verba · richtext.js
   Formato enriquecido: esquema permitido, sanitización, proyección a texto
   plano y render a HTML. NO depende del motor de edición (Tiptap): lo que se
   guarda es JSON propio, y este módulo es el único que decide qué es válido.

   Por qué existe aparte del editor:
   - Leer contenido (feed, comentarios, Hoy) no debe obligar a cargar el motor.
   - El JSON guardado se vuelve a sanitizar aquí al cargarlo, importarlo y
     guardarlo, aunque haya sido manipulado en localStorage o en un respaldo.
   - El HTML que se muestra se construye desde ese JSON con escape de texto y
     atributos; nunca se inserta HTML escrito por una persona.

   Formato (compatible con ProseMirror/Tiptap JSON):
     { type:"doc", content:[ bloque… ] }
     bloques: paragraph · heading(level 2|3) · bulletList · orderedList ·
              listItem · blockquote ; en línea: text (+marks) · hardBreak
     marcas:  bold · italic · underline · link(href)
     atributo de bloque: textAlign = center | right | justify (left = omitido)

   Perfiles (qué se permite en cada espacio):
     escritos → negrita, cursiva, subrayado, encabezados, listas, cita, alineación
     tertulia → negrita, cursiva, cita, enlaces
   ========================================================================== */
(function (root) {
  "use strict";

  var V = (root.Verba = root.Verba || {});

  var PROFILES = {
    escritos: { marks: { bold: 1, italic: 1, underline: 1 }, headings: true, lists: true, quote: true, align: true, links: false },
    tertulia: { marks: { bold: 1, italic: 1 }, headings: false, lists: false, quote: true, align: false, links: true }
  };

  var MAX_DEPTH = 6;          // anidamiento máximo de bloques
  var MAX_NODES = 3000;       // nodos máximos por documento
  var MAX_JSON = 60000;       // tamaño máximo serializado (caracteres)
  var ALIGNS = { center: 1, right: 1, justify: 1 };
  var CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

  /* ---------- Utilidades ---------- */

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function cleanText(s) {
    return String(s).replace(/[\r\n\t]+/g, " ").replace(CONTROL, "");
  }

  /* Valida un enlace. Devuelve la URL normalizada o "" si no es segura.
     Solo http, https y mailto. Un texto sin esquema ("verba.app") se trata como https. */
  function safeUrl(input) {
    if (typeof input !== "string") return "";
    var u = input.replace(CONTROL, "").trim();
    if (!u || u.length > 2048 || /\s/.test(u)) return "";
    if (!/^[a-z][a-z0-9+.\-]*:/i.test(u)) {
      if (/^[^\/?#@]+\.[^\/?#@\s]{2,}([\/?#].*)?$/.test(u)) u = "https://" + u;
      else return "";
    }
    var url;
    try { url = new URL(u); } catch (e) { return ""; }
    var p = url.protocol.toLowerCase();
    if (p === "mailto:") return /^[^@\s]+@[^@\s]+\.[^@\s]{2,}/.test(url.pathname) ? url.href : "";
    if (p !== "http:" && p !== "https:") return "";
    if (!url.hostname || url.hostname.indexOf(".") < 0 || url.username || url.password) return "";
    return url.href;
  }

  /* ---------- Sanitización ---------- */

  function Ctx(profile) { this.p = profile; this.nodes = 0; }

  function cleanMarks(marks, ctx) {
    var out = [], seen = {};
    (Array.isArray(marks) ? marks : []).forEach(function (m) {
      if (!m || typeof m.type !== "string" || seen[m.type]) return;
      if (ctx.p.marks[m.type]) { seen[m.type] = 1; out.push({ type: m.type }); return; }
      if (m.type === "link" && ctx.p.links) {
        var href = safeUrl(m.attrs && m.attrs.href);
        if (href) { seen.link = 1; out.push({ type: "link", attrs: { href: href } }); }
      }
    });
    return out;
  }

  function cleanInline(list, ctx) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (n) {
      if (!n || typeof n !== "object" || ++ctx.nodes > MAX_NODES) return;
      if (n.type === "hardBreak") { out.push({ type: "hardBreak" }); return; }
      if (n.type !== "text" || typeof n.text !== "string") return;
      var t = n.text.replace(/[\r\n]+/g, " ").replace(CONTROL, "");
      if (!t) return;
      var node = { type: "text", text: t }, marks = cleanMarks(n.marks, ctx);
      if (marks.length) node.marks = marks;
      out.push(node);
    });
    return out;
  }

  function align(attrs, ctx) {
    var a = attrs && typeof attrs.textAlign === "string" ? attrs.textAlign : "";
    return ctx.p.align && ALIGNS[a] ? a : "";
  }

  function blockNode(type, content, attrs) {
    var n = { type: type };
    if (attrs && Object.keys(attrs).length) n.attrs = attrs;
    if (content) n.content = content;
    return n;
  }

  /* allowed: tipos de bloque permitidos en este nivel */
  function cleanBlocks(list, ctx, depth, allowed) {
    var out = [];
    if (depth > MAX_DEPTH) return out;
    (Array.isArray(list) ? list : []).forEach(function (n) {
      if (!n || typeof n !== "object" || ++ctx.nodes > MAX_NODES) return;
      var t = n.type;
      if (allowed.indexOf(t) < 0) return;
      var a, c;
      if (t === "paragraph") {
        a = align(n.attrs, ctx);
        out.push(blockNode("paragraph", cleanInline(n.content, ctx), a ? { textAlign: a } : null));
      } else if (t === "heading" && ctx.p.headings) {
        var lvl = n.attrs && (n.attrs.level === 3 ? 3 : 2);
        a = align(n.attrs, ctx);
        var at = { level: lvl || 2 };
        if (a) at.textAlign = a;
        c = cleanInline(n.content, ctx);
        if (c.length) out.push(blockNode("heading", c, at));
      } else if ((t === "bulletList" || t === "orderedList") && ctx.p.lists) {
        var items = cleanBlocks(n.content, ctx, depth + 1, ["listItem"]);
        if (items.length) out.push(blockNode(t, items));
      } else if (t === "listItem") {
        var inner = cleanBlocks(n.content, ctx, depth + 1, ["paragraph", "bulletList", "orderedList"]);
        if (!inner.length || inner[0].type !== "paragraph") inner.unshift(blockNode("paragraph"));
        out.push(blockNode("listItem", inner));
      } else if (t === "blockquote" && ctx.p.quote) {
        c = cleanBlocks(n.content, ctx, depth + 1, ["paragraph"]);
        if (c.length) out.push(blockNode("blockquote", c));
      }
    });
    return out;
  }

  var TOP = ["paragraph", "heading", "bulletList", "orderedList", "blockquote"];

  /* Devuelve { doc, text } con el documento limpio y su texto plano, o null si
     no hay documento válido, está vacío o supera maxChars. */
  function sanitize(doc, profileName, maxChars) {
    var p = PROFILES[profileName];
    if (!p || !doc || typeof doc !== "object" || doc.type !== "doc") return null;
    var raw;
    try { raw = JSON.stringify(doc); } catch (e) { return null; }
    if (!raw || raw.length > MAX_JSON * 3) return null;
    var ctx = new Ctx(p);
    var content = cleanBlocks(doc.content, ctx, 0, TOP);
    var clean = { type: "doc", content: content };
    var text = toPlainText(clean);
    if (!text.trim()) return null;
    if (maxChars && text.length > maxChars) return null;
    if (JSON.stringify(clean).length > MAX_JSON) return null;
    return { doc: clean, text: text };
  }

  /* ---------- Texto plano ---------- */

  function inlineText(content) {
    return (content || []).map(function (n) { return n.type === "hardBreak" ? "\n" : (n.text || ""); }).join("");
  }

  function blocksText(blocks, indent) {
    var lines = [];
    (blocks || []).forEach(function (b) {
      if (b.type === "paragraph" || b.type === "heading") {
        lines.push(indent + inlineText(b.content));
      } else if (b.type === "blockquote") {
        (b.content || []).forEach(function (p) { lines.push(indent + "\u201C" + inlineText(p.content) + "\u201D"); });
      } else if (b.type === "bulletList" || b.type === "orderedList") {
        (b.content || []).forEach(function (li, i) {
          var mark = b.type === "bulletList" ? "\u2022 " : (i + 1) + ". ";
          var inner = blocksText(li.content, "");
          inner.forEach(function (ln, k) { lines.push(indent + (k === 0 ? mark : "  ") + ln); });
        });
      }
    });
    return lines;
  }

  /* Proyección a texto plano. Cada párrafo es una línea: así los versos y los
     saltos de línea de los escritos antiguos se conservan idénticos. */
  function toPlainText(doc) {
    if (!doc || !Array.isArray(doc.content)) return "";
    return blocksText(doc.content, "").join("\n").replace(/\s+$/, "").replace(/^\s*\n/, "");
  }

  /* Texto plano (escritos antiguos) → documento: una línea = un párrafo. */
  function textToDoc(text) {
    var lines = String(text == null ? "" : text).replace(/\r\n?/g, "\n").replace(CONTROL, "").split("\n");
    return {
      type: "doc",
      content: lines.map(function (ln) {
        return ln ? { type: "paragraph", content: [{ type: "text", text: ln }] } : { type: "paragraph" };
      })
    };
  }

  /* Un borrador puede ser JSON de documento o texto plano. */
  function parseDraft(s, profileName, maxChars) {
    if (typeof s !== "string" || !s) return null;
    if (s.charAt(0) === "{") {
      try {
        var r = sanitize(JSON.parse(s), profileName, maxChars);
        if (r) return r.doc;
      } catch (e) { /* era texto que empieza por llave */ }
    }
    return textToDoc(s);
  }

  function counts(text) {
    var t = String(text || "").trim();
    return { chars: String(text || "").length, words: t ? t.split(/\s+/).length : 0 };
  }

  /* ---------- Render HTML seguro ---------- */

  function renderInline(content) {
    return (content || []).map(function (n) {
      if (n.type === "hardBreak") return "<br>";
      var h = esc(n.text);
      var m = {};
      (n.marks || []).forEach(function (k) { m[k.type] = k; });
      if (m.underline) h = "<u>" + h + "</u>";
      if (m.italic) h = "<em>" + h + "</em>";
      if (m.bold) h = "<strong>" + h + "</strong>";
      if (m.link) h = '<a href="' + esc(m.link.attrs.href) + '" target="_blank" rel="noopener noreferrer nofollow ugc">' + h + "</a>";
      return h;
    }).join("");
  }

  function cls(base, b) {
    var a = b.attrs && b.attrs.textAlign;
    var c = (base ? base + " " : "") + (ALIGNS[a] ? "rt-" + a : "");
    c = c.trim();
    return c ? ' class="' + c + '"' : "";
  }

  function renderBlocks(blocks) {
    return (blocks || []).map(function (b) {
      switch (b.type) {
        case "paragraph": return "<p" + cls("", b) + ">" + renderInline(b.content) + "</p>";
        case "heading":
          return b.attrs && b.attrs.level === 3
            ? "<h5" + cls("rt-sub", b) + ">" + renderInline(b.content) + "</h5>"
            : "<h4" + cls("rt-title", b) + ">" + renderInline(b.content) + "</h4>";
        case "blockquote": return "<blockquote>" + renderBlocks(b.content) + "</blockquote>";
        case "bulletList": return "<ul>" + renderBlocks(b.content) + "</ul>";
        case "orderedList": return "<ol>" + renderBlocks(b.content) + "</ol>";
        case "listItem": return "<li>" + renderBlocks(b.content) + "</li>";
        default: return "";
      }
    }).join("");
  }

  /* Solo se renderiza un documento ya sanitizado. */
  function render(doc, profileName) {
    var r = sanitize(doc, profileName || "escritos");
    return r ? renderBlocks(r.doc.content) : "";
  }

  V.richtext = {
    PROFILES: PROFILES,
    safeUrl: safeUrl,
    sanitize: sanitize,
    toPlainText: toPlainText,
    textToDoc: textToDoc,
    parseDraft: parseDraft,
    counts: counts,
    render: render,
    cleanText: cleanText,
    esc: esc
  };
})(typeof window !== "undefined" ? window : globalThis);
