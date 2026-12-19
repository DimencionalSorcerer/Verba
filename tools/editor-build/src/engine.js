/* Verba · motor de edición (Tiptap/ProseMirror). Se compila a vendor/verba-editor.js.
   Expone window.VerbaEditorEngine.create(opts). La interfaz (barra, menús, contadores)
   vive en editor.js, fuera del bundle, para mantenerla legible y sin recompilar. */
import { Editor } from "@tiptap/core";
import Document from "@tiptap/extension-document";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import HardBreak from "@tiptap/extension-hard-break";
import Bold from "@tiptap/extension-bold";
import Italic from "@tiptap/extension-italic";
import Underline from "@tiptap/extension-underline";
import Heading from "@tiptap/extension-heading";
import BulletList from "@tiptap/extension-bullet-list";
import OrderedList from "@tiptap/extension-ordered-list";
import ListItem from "@tiptap/extension-list-item";
import Blockquote from "@tiptap/extension-blockquote";
import TextAlign from "@tiptap/extension-text-align";
import History from "@tiptap/extension-history";
import Link from "@tiptap/extension-link";
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

/* Perfiles: deben coincidir con Verba.richtext.PROFILES (que es quien valida lo guardado). */
function extensionsFor(profile, opts) {
  var list = [Document, Paragraph, Text, HardBreak, History, Bold, Italic,
    Blockquote.extend({ content: "paragraph+" })];
  if (profile === "escritos") {
    list.push(
      Underline,
      Heading.configure({ levels: [2, 3] }),
      BulletList, OrderedList,
      /* Tab y Shift+Tab se dejan al navegador (anidar listas no justifica atrapar el teclado). */
      ListItem.extend({
        addKeyboardShortcuts: function () {
          var name = this.name, ed = this.editor;
          return {
            Enter: function () { return ed.commands.splitListItem(name); },
            "Mod-]": function () { return ed.commands.sinkListItem(name); },
            "Mod-[": function () { return ed.commands.liftListItem(name); }
          };
        }
      }),
      TextAlign.configure({ types: ["heading", "paragraph"], alignments: ["left", "center", "right", "justify"] })
    );
  } else {
    list.push(Link.configure({
      openOnClick: false,
      autolink: false,
      linkOnPaste: true,
      defaultProtocol: "https",
      protocols: ["http", "https", "mailto"],
      isAllowedUri: function (url) { return !!opts.safeUrl(url); },
      HTMLAttributes: { rel: "noopener noreferrer nofollow ugc", target: "_blank" }
    }));
  }
  /* Tope de caracteres: se rechaza lo que lo supere (como el maxlength del textarea); borrar siempre se permite. */
  list.push(Extension.create({
    name: "verbaLimit",
    addProseMirrorPlugins: function () {
      var max = opts.maxChars;
      return [new Plugin({
        key: new PluginKey("verbaLimit"),
        filterTransaction: function (tr, state) {
          if (!tr.docChanged || !max) return true;
          var measure = opts.measure || function (d) { return d.textBetween(0, d.content.size, "\n").length; };
          var next = measure(tr.doc), prev = measure(state.doc);
          return next <= max || next <= prev;
        }
      })];
    }
  }));
  return list;
}

function create(opts) {
  var profile = opts.profile === "escritos" ? "escritos" : "tertulia";
  var editor = new Editor({
    element: opts.element,
    extensions: extensionsFor(profile, opts),
    content: opts.content || { type: "doc", content: [{ type: "paragraph" }] },
    editorProps: {
      attributes: Object.assign({
        role: "textbox",
        "aria-multiline": "true",
        spellcheck: "true",
        autocapitalize: "sentences",
        class: "vedit__pm"
      }, opts.attributes || {}),
      scrollThreshold: { top: 70, bottom: 24, left: 0, right: 0 },
      scrollMargin: { top: 70, bottom: 24, left: 0, right: 0 }
    },
    onUpdate: function () { if (opts.onUpdate) opts.onUpdate(); },
    onSelectionUpdate: function () { if (opts.onSelection) opts.onSelection(); },
    onTransaction: function () { if (opts.onSelection) opts.onSelection(); },
    onFocus: function () { if (opts.onFocus) opts.onFocus(); },
    onBlur: function () { if (opts.onBlur) opts.onBlur(); }
  });

  function chain() { return editor.chain().focus(); }
  var cmds = {
    bold: function () { return chain().toggleBold().run(); },
    italic: function () { return chain().toggleItalic().run(); },
    underline: function () { return chain().toggleUnderline().run(); },
    heading: function (lvl) { return lvl ? chain().toggleHeading({ level: lvl }).run() : chain().setParagraph().run(); },
    bulletList: function () { return chain().toggleBulletList().run(); },
    orderedList: function () { return chain().toggleOrderedList().run(); },
    blockquote: function () { return chain().toggleBlockquote().run(); },
    align: function (a) { return chain().setTextAlign(a).run(); },
    undo: function () { return chain().undo().run(); },
    redo: function () { return chain().redo().run(); },
    insert: function (txt) { return chain().insertContent(String(txt)).run(); },
    link: function (href) {
      if (!href) return chain().extendMarkRange("link").unsetLink().run();
      var sel = editor.state.selection;
      if (sel.empty && !editor.isActive("link")) {
        return chain().insertContent({ type: "text", text: href.replace(/^mailto:/, ""), marks: [{ type: "link", attrs: { href: href } }] }).run();
      }
      return chain().extendMarkRange("link").setLink({ href: href }).run();
    }
  };

  return {
    exec: function (name, arg) { return cmds[name] ? cmds[name](arg) : false; },
    isActive: function (name, arg) {
      if (name === "heading") return editor.isActive("heading", { level: arg });
      if (name === "align") return editor.isActive({ textAlign: arg });
      return editor.isActive(name);
    },
    can: function (name) {
      if (name === "undo") return editor.can().undo();
      if (name === "redo") return editor.can().redo();
      return true;
    },
    linkHref: function () { var a = editor.getAttributes("link"); return a && a.href ? a.href : ""; },
    hasSelection: function () { return !editor.state.selection.empty; },
    getJSON: function () { return editor.getJSON(); },
    getText: function () { return editor.state.doc.textBetween(0, editor.state.doc.content.size, "\n"); },
    setContent: function (json) { editor.commands.setContent(json, { emitUpdate: false }); },
    isEmpty: function () { return editor.isEmpty; },
    focus: function () { editor.commands.focus(); },
    dom: function () { return editor.view.dom; },
    destroy: function () { editor.destroy(); }
  };
}

window.VerbaEditorEngine = { create: create, version: "tiptap-3.35.3" };
