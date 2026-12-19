import assert from "node:assert/strict";
import { boot, sleep, until, click, submit, ls, MIN, DAY } from "./helpers.mjs";

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
  try { await fn(); passed++; console.log("  ✓ " + name); }
  catch (e) { failed++; failures.push([name, e]); console.log("  ✗ " + name + "\n      " + (e && e.message || e).toString().split("\n")[0]); }
}
const suite = (n) => console.log("\n" + n);

const OLD_ENTRY = (id, vis, ageMs = 3 * DAY) => ({
  id, kind: "reflection", type: "reflexion", genres: [], themes: [], title: "Antiguo " + id, text: "Verso uno\nVerso dos\n\n  con sangría",
  authorName: "Tú", source: "", tags: [], visibility: vis, dailyCandidate: false, dailyStatus: "none", dailyUsed: false,
  publishedBy: "u-local", createdAt: new Date(Date.now() - ageMs).toISOString(), savedCount: 0, likeCount: 0
});

/* ============ 1. richtext ============ */
suite("richtext · sanitización y render");
{
  const { w } = await boot();
  const R = w.Verba.richtext;
  await test("enlaces: solo http, https y mailto; esquema implícito → https", () => {
    assert.equal(R.safeUrl("javascript:alert(1)"), "");
    assert.equal(R.safeUrl("data:text/html,<script>"), "");
    assert.equal(R.safeUrl("  JaVaScRiPt:alert(1)"), "");
    assert.equal(R.safeUrl("vbscript:x"), "");
    assert.equal(R.safeUrl("https://user:pw@evil.com"), "");
    assert.equal(R.safeUrl("verba.app/x?y=1"), "https://verba.app/x?y=1");
    assert.equal(R.safeUrl("mailto:a@b.co"), "mailto:a@b.co");
    assert.equal(R.safeUrl("http://localhost"), "");
    assert.equal(R.safeUrl("https://a b.com"), "");
  });
  await test("nodos, marcas y atributos fuera de la lista blanca se eliminan", () => {
    const evil = { type: "doc", content: [
      { type: "script", content: [{ type: "text", text: "alert(1)" }] },
      { type: "paragraph", attrs: { onclick: "x()", textAlign: "center" }, content: [
        { type: "text", text: "<img src=x onerror=alert(1)>", marks: [{ type: "bold", attrs: { style: "x" } }, { type: "link", attrs: { href: "javascript:alert(1)" } }, { type: "highlight" }] }] },
      { type: "image", attrs: { src: "http://x/y.png" } }] };
    const r = R.sanitize(evil, "escritos", 2000);
    assert.equal(r.doc.content.length, 1);
    const p = r.doc.content[0];
    assert.equal(JSON.stringify(p.attrs), JSON.stringify({ textAlign: "center" }));
    assert.equal(JSON.stringify(p.content[0].marks), JSON.stringify([{ type: "bold" }]));
    const html = R.render(r.doc, "escritos");
    assert.ok(!/<img|<script|onerror=|javascript:/i.test(html.replace(/&lt;img[^&]*&gt;/g, "")), html);
    assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"), "el texto se muestra escapado");
  });
  await test("perfiles: Escritos no admite enlaces; Tertulia no admite encabezados, listas ni alineación", () => {
    const link = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "https://a.com" } }] }] }] };
    assert.equal(R.sanitize(link, "escritos").doc.content[0].content[0].marks, undefined);
    assert.equal(R.sanitize(link, "tertulia").doc.content[0].content[0].marks[0].attrs.href, "https://a.com/");
    const rich = { type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "T" }] }, { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "i" }] }] }] }, { type: "paragraph", attrs: { textAlign: "right" }, content: [{ type: "text", text: "p" }] }] };
    const t = R.sanitize(rich, "tertulia").doc;
    assert.equal(JSON.stringify(t.content.map((b) => b.type)), JSON.stringify(["paragraph"]));
    assert.equal(t.content[0].attrs, undefined);
  });
  await test("texto plano ↔ documento conserva líneas, versos y espacios (compatibilidad con escritos antiguos)", () => {
    const old = "Verso uno\nVerso dos\n\n  con sangría\nfin";
    assert.equal(R.toPlainText(R.textToDoc(old)), old);
  });
  await test("proyección a texto plano: listas, citas y encabezados", () => {
    const d = { type: "doc", content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Título" }] },
      { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "a" }] }] }, { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "b" }] }] }] },
      { type: "orderedList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "uno" }] }] }] },
      { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "cita" }] }] }] };
    assert.equal(R.toPlainText(d), "Título\n• a\n• b\n1. uno\n“cita”");
  });
  await test("límites: vacío y exceso de caracteres se rechazan; caracteres de control y bidi se eliminan", () => {
    assert.equal(R.sanitize({ type: "doc", content: [{ type: "paragraph" }] }, "escritos", 10), null);
    assert.equal(R.sanitize(R.textToDoc("x".repeat(11)), "escritos", 10), null);
    const r = R.sanitize(R.textToDoc("a\u202Eb\u0000c"), "escritos", 10);
    assert.equal(r.text, "abc");
  });
  await test("profundidad y número de nodos acotados (documentos hostiles)", () => {
    let node = { type: "paragraph", content: [{ type: "text", text: "x" }] };
    for (let i = 0; i < 50; i++) node = { type: "blockquote", content: [node] };
    assert.doesNotThrow(() => R.sanitize({ type: "doc", content: [node] }, "escritos", 2000));
    const big = { type: "doc", content: Array.from({ length: 5000 }, () => ({ type: "paragraph", content: [{ type: "text", text: "x" }] })) };
    const r = R.sanitize(big, "escritos", 100000);
    assert.ok(!r || r.doc.content.length <= 3000);
  });
}

/* ============ 2. política ============ */
suite("policy · ventanas de edición");
{
  const { w } = await boot();
  const P = w.Verba.policy, now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  await test("duraciones centralizadas: 30 min escritos y temas, 10 min comentarios", () => {
    assert.equal(P.WINDOWS.entry, 30 * MIN); assert.equal(P.WINDOWS.topic, 30 * MIN); assert.equal(P.WINDOWS.comment, 10 * MIN);
  });
  await test("borrador nunca publicado: editable sin límite", () => {
    const s = P.status("entry", { visibility: "private", publishedAt: "" }, {}, now + 400 * DAY);
    assert.equal(s.state, "draft");
  });
  await test("publicado: abierto dentro de 30 min y bloqueado después", () => {
    const e = { visibility: "public", publishedAt: iso(now) };
    assert.equal(P.status("entry", e, {}, now + 29 * MIN).state, "open");
    assert.equal(P.status("entry", e, {}, now + 31 * MIN).state, "locked");
  });
  await test("una vez publicado, despublicar no devuelve el estado de borrador", () => {
    const e = { visibility: "private", publishedAt: iso(now - 40 * MIN) };
    assert.equal(P.status("entry", e, {}, now).state, "locked");
  });
  await test("comentarios y temas usan createdAt", () => {
    assert.equal(P.status("comment", { createdAt: iso(now - 11 * MIN) }, {}, now).state, "locked");
    assert.equal(P.status("comment", { createdAt: iso(now - 9 * MIN) }, {}, now).state, "open");
    assert.equal(P.status("topic", { createdAt: iso(now - 29 * MIN) }, {}, now).state, "open");
  });
  await test("legacy: plazo común de la migración; sin dato de migración queda bloqueado", () => {
    const meta = { editMigration: { until: iso(now + 7 * DAY) } };
    const e = { visibility: "public", publishedAt: iso(now - 90 * DAY), legacy: true };
    assert.equal(P.status("entry", e, meta, now + 6 * DAY).state, "open");
    assert.equal(P.status("entry", e, meta, now + 8 * DAY).state, "locked");
    assert.equal(P.status("entry", e, {}, now).state, "locked");
  });
}

/* ============ 3. storage ============ */
suite("storage · migración, guardado confirmado y política en la capa de datos");
{
  await test("migración: escritos públicos antiguos reciben publishedAt, legacy y un plazo único de 7 días", async () => {
    const { w } = await boot({ seed: { "verba.v2.entries": [OLD_ENTRY("e-pub", "public"), OLD_ENTRY("e-priv", "private")] } });
    const es = ls(w, "verba.v2.entries"), meta = ls(w, "verba.v2.meta");
    const pub = es.find((e) => e.id === "e-pub"), priv = es.find((e) => e.id === "e-priv");
    assert.equal(pub.legacy, true); assert.equal(pub.publishedAt, pub.createdAt);
    assert.equal(priv.legacy, false); assert.equal(priv.publishedAt, "");
    assert.ok(meta.editMigration.until);
    const span = Date.parse(meta.editMigration.until) - Date.parse(meta.editMigration.at);
    assert.equal(span, 7 * DAY);
    assert.equal(pub.text, "Verso uno\nVerso dos\n\n  con sangría", "el texto original no cambia");
    assert.equal(w.Verba.storage.editStatus("entry", "e-pub").state, "open");
    assert.equal(w.Verba.storage.editStatus("entry", "e-priv").state, "draft");
  });
  await test("el plazo de transición no se reinicia al recargar (segundo arranque con los mismos datos)", async () => {
    const a = await boot({ seed: { "verba.v2.entries": [OLD_ENTRY("e-pub", "public")] } });
    const snapshot = { e: a.w.localStorage.getItem("verba.v2.entries"), m: a.w.localStorage.getItem("verba.v2.meta") };
    const b = await boot({ seed: { "verba.v2.entries": snapshot.e, "verba.v2.meta": snapshot.m }, skew: 3 * DAY });
    assert.equal(b.w.localStorage.getItem("verba.v2.meta"), snapshot.m, "meta intacta");
    assert.equal(b.w.Verba.storage.editStatus("entry", "e-pub").state, "open");
    const c = await boot({ seed: { "verba.v2.entries": snapshot.e, "verba.v2.meta": snapshot.m }, skew: 8 * DAY });
    assert.equal(c.w.Verba.storage.editStatus("entry", "e-pub").state, "locked");
    assert.equal(c.w.Verba.storage.updateEntry("e-pub", { text: "cambio tardío" }), null);
    assert.equal(c.w.Verba.storage.lastError().code, "locked");
  });
  await test("despublicar y republicar no reinicia la transición ni el plazo", async () => {
    const { w } = await boot({ seed: { "verba.v2.entries": [OLD_ENTRY("e-pub", "public")] }, skew: 0 });
    const ST = w.Verba.storage, before = ST.entries()[0];
    ST.updateEntry("e-pub", { visibility: "private", text: before.text });
    ST.updateEntry("e-pub", { visibility: "public", text: before.text });
    const after = ST.entries()[0];
    assert.equal(after.publishedAt, before.publishedAt); assert.equal(after.legacy, true);
    w.__skew = 8 * DAY;
    assert.equal(ST.editStatus("entry", "e-pub").state, "locked");
  });
  await test("falla de escritura en la migración: datos originales intactos, la app sigue y el escrito no se bloquea", async () => {
    const seed = { "verba.v2.entries": [OLD_ENTRY("e-pub", "public")] };
    const raw = JSON.stringify(seed["verba.v2.entries"]);
    const { w } = await boot({ seed, failWrite: "verba.v2.meta" });
    const stored = JSON.parse(w.localStorage.getItem("verba.v2.entries"))[0];
    assert.equal(stored.legacy, false, "la migración se revirtió");
    assert.equal(stored.publishedAt, "");
    assert.equal(stored.text, "Verso uno\nVerso dos\n\n  con sangría", "el contenido original no cambió");
    void raw;
    assert.equal(w.localStorage.getItem("verba.v2.meta"), null);
    const st = w.Verba.storage.editStatus("entry", "e-pub");
    assert.equal(st.state, "open", "sin sellar no se bloquea");
    assert.equal(st.reason, "migration-pending");
  });
  await test("nuevo escrito privado: sin publishedAt; al publicarlo se fija y no cambia", async () => {
    const { w } = await boot();
    const ST = w.Verba.storage;
    const e = ST.addEntry({ kind: "reflection", type: "reflexion", text: "hola", visibility: "private", authorName: "Tú" });
    assert.equal(e.publishedAt, ""); assert.equal(ST.editStatus("entry", e.id).state, "draft");
    const p = ST.updateEntry(e.id, { text: "hola", visibility: "public" });
    assert.ok(p.publishedAt); const t0 = p.publishedAt;
    w.__skew = 5 * MIN;
    const q = ST.updateEntry(e.id, { text: "hola 2", visibility: "public" });
    assert.equal(q.publishedAt, t0, "no se reinicia");
    assert.ok(q.editedAt, "marca de edición");
  });
  await test("escrito nuevo publicado: editable 30 min y luego solo lectura (aplicado en la capa de datos)", async () => {
    const { w } = await boot();
    const ST = w.Verba.storage;
    const e = ST.addEntry({ kind: "reflection", type: "reflexion", text: "publicado", visibility: "public", authorName: "Tú" });
    w.__skew = 29 * MIN;
    assert.ok(ST.updateEntry(e.id, { text: "a tiempo" }));
    w.__skew = 31 * MIN;
    assert.equal(ST.updateEntry(e.id, { text: "tarde" }), null);
    assert.equal(ST.lastError().code, "locked");
    assert.equal(ST.entries()[0].text, "a tiempo", "el contenido anterior no se tocó");
  });
  await test("metadatos inmutables: no se puede cambiar autor, fechas ni contadores desde fields", async () => {
    const { w } = await boot();
    const ST = w.Verba.storage;
    const e = ST.addEntry({ kind: "reflection", type: "reflexion", text: "x", visibility: "public", authorName: "Tú" });
    const u = ST.updateEntry(e.id, { text: "y", publishedBy: "u-otro", createdAt: "2001-01-01T00:00:00Z", publishedAt: "2001-01-01T00:00:00Z", id: "otro", likeCount: 99, savedCount: 99, legacy: true, editedAt: "" });
    assert.equal(u.publishedBy, "u-local"); assert.equal(u.id, e.id); assert.equal(u.createdAt, e.createdAt);
    assert.equal(u.publishedAt, e.publishedAt); assert.equal(u.likeCount, 0); assert.equal(u.savedCount, 0); assert.equal(u.legacy, false);
    assert.equal(ST.entries().length, 1, "sin duplicados");
  });
  await test("guardado confirmado: si localStorage falla, el contenido anterior sigue intacto y se informa", async () => {
    const { w } = await boot();
    const ST = w.Verba.storage;
    const e = ST.addEntry({ kind: "reflection", type: "reflexion", text: "original", visibility: "private", authorName: "Tú" });
    const proto = w.Storage.prototype, real = proto.setItem;
    proto.setItem = function (k, v) { if (k === "verba.v2.entries") { const err = new w.Error("quota"); err.name = "QuotaExceededError"; throw err; } return real.call(this, k, v); };
    const r = ST.updateEntry(e.id, { text: "nuevo" });
    proto.setItem = real;
    assert.equal(r, null); assert.equal(ST.lastError().code, "storage");
    assert.equal(ST.entries()[0].text, "original"); assert.equal(ls(w, "verba.v2.entries")[0].text, "original");
    assert.ok(ST.updateEntry(e.id, { text: "ahora sí" }));
  });
  await test("doc enriquecido: texto plano derivado, doc sanitizado; un doc alterado no puede inyectar HTML", async () => {
    const { w } = await boot();
    const ST = w.Verba.storage;
    const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hola ", marks: [{ type: "bold" }] }, { type: "text", text: "<script>x</script>" }] }, { type: "iframe" }] };
    const e = ST.addEntry({ kind: "reflection", type: "reflexion", text: "IGNORADO", doc, visibility: "private", authorName: "Tú" });
    assert.equal(e.text, "Hola <script>x</script>"); assert.equal(e.doc.content.length, 1);
    // manipulación directa de localStorage + recarga
    const raw = ls(w, "verba.v2.entries"); raw[0].doc.content[0].content[1].marks = [{ type: "link", attrs: { href: "javascript:alert(1)" } }];
    const b = await boot({ seed: { "verba.v2.entries": raw } });
    const html = b.w.Verba.richtext.render(b.w.Verba.storage.entries()[0].doc, "escritos");
    assert.ok(!/href=/.test(html) && !/<script/.test(html), html);
  });
  await test("importación: respaldo de versión anterior (sin campos nuevos) se acepta y se muestra", async () => {
    const { w } = await boot();
    const ST = w.Verba.storage;
    const backup = JSON.stringify({ app: "verba", schema: 2, entries: [OLD_ENTRY("imp-1", "private"), OLD_ENTRY("imp-2", "public", 5 * DAY)], comments: [], topics: [], saved: [], liked: [] });
    const r = ST.importBackup(backup);
    assert.equal(r.entries, 2);
    const e2 = ST.entries().find((e) => e.id === "imp-2");
    assert.equal(e2.legacy, false, "no trae plazo de transición de otro dispositivo");
    assert.equal(ST.editStatus("entry", "imp-2").state, "locked");
    assert.equal(ST.editStatus("entry", "imp-1").state, "draft");
    assert.ok(ST.entries().find((e) => e.id === "imp-1").text.includes("sangría"));
  });
  await test("importación no reescribe contenido bloqueado ni sus metadatos de publicación", async () => {
    const { w } = await boot();
    const ST = w.Verba.storage;
    const e = ST.addEntry({ kind: "reflection", type: "reflexion", text: "versión original", visibility: "public", authorName: "Tú" });
    w.__skew = 40 * MIN;
    const exported = JSON.parse(ST.exportJSON());
    exported.entries[0].text = "versión manipulada"; exported.entries[0].publishedAt = new Date().toISOString();
    const r = ST.importBackup(JSON.stringify(exported));
    assert.equal(r.locked, 1);
    assert.equal(ST.entries()[0].text, "versión original");
    // y con un respaldo sin cambios de contenido, el metadato publicado no se reinicia
    exported.entries[0].text = "versión original";
    ST.importBackup(JSON.stringify(exported));
    assert.equal(ST.entries()[0].publishedAt, e.publishedAt);
  });
  await test("exportar → importar conserva doc y campos nuevos (ida y vuelta)", async () => {
    const a = await boot();
    const doc = { type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Hola" }] }, { type: "paragraph", attrs: { textAlign: "center" }, content: [{ type: "text", text: "mundo", marks: [{ type: "italic" }] }] }] };
    a.w.Verba.storage.addEntry({ kind: "reflection", type: "reflexion", text: "", doc, visibility: "private", authorName: "Tú" });
    const json = a.w.Verba.storage.exportJSON();
    assert.equal(JSON.parse(json).schema, 3);
    const b = await boot();
    b.w.Verba.storage.importBackup(json);
    assert.equal(JSON.stringify(b.w.Verba.storage.entries()[0].doc), JSON.stringify(doc));
  });
  await test("borradores: se guardan, se recuperan, se limitan y se borran con resetLocal", async () => {
    const { w } = await boot();
    const ST = w.Verba.storage;
    assert.equal(ST.setDraft("entry:new", { text: "a medio escribir", title: "T" }), true);
    assert.equal(ST.draft("entry:new").text, "a medio escribir");
    assert.equal(ST.setDraft("no valido!", { text: "x" }), false);
    for (let i = 0; i < 40; i++) ST.setDraft("entry:x" + i, { text: "t" + i });
    assert.ok(Object.keys(ls(w, "verba.v2.drafts")).length <= 30);
    ST.resetLocal({ profile: false });
    assert.equal(ST.draft("entry:new"), null);
  });
  await test("comentarios y temas: edición con plazo, sin cambiar autoría ni fecha", async () => {
    const { w } = await boot();
    const ST = w.Verba.storage;
    const t = ST.addTopic({ title: "Tema", prompt: "p", type: "libre", theme: "vida", authorName: "Tú", visibility: "public", entryIds: [] });
    const c = ST.addComment({ targetType: "topic", targetId: t.id, parentId: null, authorName: "Tú", text: "hola" });
    w.__skew = 9 * MIN;
    const c2 = ST.updateComment(c.id, { text: "hola editado", publishedBy: "otro", createdAt: "2000-01-01" });
    assert.equal(c2.text, "hola editado"); assert.equal(c2.createdAt, c.createdAt); assert.equal(c2.publishedBy, "u-local"); assert.ok(c2.editedAt);
    const t2 = ST.updateTopic(t.id, { title: "Tema 2", prompt: "q", status: "closed", theme: "otro" });
    assert.equal(t2.title, "Tema 2"); assert.equal(t2.theme, t.theme); assert.equal(t2.status, "open");
    w.__skew = 11 * MIN;
    assert.equal(ST.updateComment(c.id, { text: "tarde" }), null);
    assert.equal(ST.lastError().code, "locked");
    assert.ok(ST.updateTopic(t.id, { title: "Tema 3" }), "el tema sigue dentro de sus 30 min");
    assert.equal(ST.comments().length, 1, "sin duplicados");
  });
}

/* ============ 4. Interfaz y editor (app completa en jsdom) ============ */
suite("editor · integración en la app (Tiptap real)");
{
  const fillEntry = (b, w) => {
    const f = b.$('form[data-form="entry"]');
    f.elements.type.value = f.elements.type.options[1].value;
    return f;
  };
  const rec = (b) => b.w.Verba.editor._registry[0];

  await test("el motor NO se carga al arrancar; se carga al abrir un editor", async () => {
    const b = await boot();
    assert.ok(!b.loader.requested.some((p) => p.startsWith("vendor/")), "sin carga al inicio");
    assert.equal(b.w.VerbaEditorEngine, undefined);
    click(b.w, b.$('[data-act="newEntry"]'));
    await until(() => b.$('.vedit[data-state="ready"]'));
    assert.ok(b.loader.requested.some((p) => p.startsWith("vendor/verba-editor.js")));
    assert.ok(b.$(".vedit__bar [data-cmd=bold]") && b.$(".vedit__bar [data-cmd=underline]") && b.$('[data-pop="heading"]') && b.$("[data-cmd=bulletList]") && b.$("[data-cmd=orderedList]") && b.$("[data-cmd=blockquote]") && b.$('[data-pop="align"]') && b.$("[data-cmd=undo]") && b.$("[data-cmd=redo]"), "herramientas de Escritos");
    assert.ok(!b.$("[data-cmd=link]") && !b.$('[data-pop="emoji"]'), "Escritos no tiene enlaces ni emojis");
    assert.ok(b.$("[data-ed-act=preview]"), "vista previa");
    assert.ok(b.$(".vedit__count").textContent.includes("0 palabras"));
  });

  await test("crear escrito: formato, contadores, borrador automático, guardado y borrador limpiado", async () => {
    const b = await boot();
    click(b.w, b.$('[data-act="newEntry"]'));
    await until(() => b.$('.vedit[data-state="ready"]'));
    const c = rec(b).ctl;
    c.exec("insert", "Hola mundo");
    c.exec("bold");
    await sleep(20);
    assert.ok(b.$(".vedit__count").textContent.startsWith("2 palabras"), b.$(".vedit__count").textContent);
    await until(() => b.w.Verba.storage.draft("entry:new"), 2500);
    assert.ok(b.$(".vedit__state").textContent.includes("Borrador guardado"));
    const f = fillEntry(b, b.w); f.elements.visibility.value = "private";
    submit(b.w, f);
    await sleep(30);
    const es = ls(b.w, "verba.v2.entries");
    assert.equal(es.length, 1); assert.equal(es[0].text, "Hola mundo"); assert.equal(es[0].doc.type, "doc");
    assert.equal(b.w.Verba.storage.draft("entry:new"), null, "borrador limpiado");
    await sleep(900);
    assert.equal(b.w.Verba.storage.draft("entry:new"), null, "no se reescribe tras guardar");
  });

  await test("herramientas de formato: negrita, cursiva, subrayado, título, listas, cita, alineación, deshacer y rehacer", async () => {
    const b = await boot();
    click(b.w, b.$('[data-act="newEntry"]'));
    await until(() => b.$('.vedit[data-state="ready"]'));
    const c = rec(b).ctl;
    c.exec("bold"); c.exec("italic"); c.exec("underline"); c.exec("insert", "uno");
    let j = JSON.stringify(c.getJSON());
    assert.ok(j.includes('"bold"') && j.includes('"italic"') && j.includes('"underline"'));
    c.exec("heading", 2); assert.ok(JSON.stringify(c.getJSON()).includes('"heading"'));
    c.exec("heading", 0); c.exec("bulletList"); assert.ok(JSON.stringify(c.getJSON()).includes("bulletList"));
    c.exec("bulletList"); c.exec("orderedList"); assert.ok(JSON.stringify(c.getJSON()).includes("orderedList"));
    c.exec("orderedList"); c.exec("blockquote"); assert.ok(JSON.stringify(c.getJSON()).includes("blockquote"));
    c.exec("blockquote"); c.exec("align", "center"); assert.ok(JSON.stringify(c.getJSON()).includes('"center"'));
    c.exec("undo"); assert.ok(!JSON.stringify(c.getJSON()).includes('"center"'), "deshacer");
    c.exec("redo"); assert.ok(JSON.stringify(c.getJSON()).includes('"center"'), "rehacer");
    // botones de la barra
    const bold = b.$("[data-cmd=bold]"); click(b.w, bold);
    assert.ok(["true", "false"].includes(bold.getAttribute("aria-pressed")));
  });

  await test("menús de la barra: encabezado y alineación se abren y aplican; Escape cierra el menú sin cerrar el panel", async () => {
    const b = await boot();
    click(b.w, b.$('[data-act="newEntry"]'));
    await until(() => b.$('.vedit[data-state="ready"]'));
    rec(b).ctl.exec("insert", "texto");
    click(b.w, b.$('[data-pop="heading"]'));
    assert.equal(b.$(".vedit__pop").hidden, false);
    click(b.w, b.$('.vedit__pop [data-cmd=heading][data-arg="3"]'));
    assert.ok(JSON.stringify(rec(b).ctl.getJSON()).includes('"level":3'));
    assert.equal(b.$(".vedit__pop").hidden, true);
    click(b.w, b.$('[data-pop="align"]'));
    b.$('[data-pop="align"]').dispatchEvent(new b.w.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    assert.equal(b.$(".vedit__pop").hidden, true);
    assert.equal(b.$("#panel").hidden, false, "el panel sigue abierto");
  });

  await test("vista previa muestra el contenido formateado y se puede volver a editar", async () => {
    const b = await boot();
    click(b.w, b.$('[data-act="newEntry"]'));
    await until(() => b.$('.vedit[data-state="ready"]'));
    rec(b).ctl.exec("bold"); rec(b).ctl.exec("insert", "Prueba");
    click(b.w, b.$("[data-ed-act=preview]"));
    assert.equal(b.$(".vedit__preview").hidden, false);
    assert.ok(b.$(".vedit__preview").innerHTML.includes("<strong>Prueba</strong>"));
    assert.equal(b.$(".vedit__surface").hidden, true);
    click(b.w, b.$("[data-ed-act=preview]"));
    assert.equal(b.$(".vedit__surface").hidden, false);
  });

  await test("recuperación: al cerrar y volver a abrir el editor reaparece el contenido, con aviso y opción de descartar", async () => {
    const b = await boot();
    click(b.w, b.$('[data-act="newEntry"]'));
    await until(() => b.$('.vedit[data-state="ready"]'));
    rec(b).ctl.exec("insert", "texto a medias");
    b.$('input[name="title"]').value = "Mi título"; b.$('input[name="title"]').dispatchEvent(new b.w.Event("input", { bubbles: true }));
    await until(() => b.w.Verba.storage.draft("entry:new"), 2500);
    click(b.w, b.$('[data-act="close"]'));
    await sleep(30);
    click(b.w, b.$('[data-act="newEntry"]'));
    await until(() => b.$('.vedit[data-state="ready"]'));
    assert.ok(b.$(".vedit__notice").textContent.includes("Recuperamos"), "aviso");
    assert.equal(rec(b).ctl.getText(), "texto a medias");
    assert.equal(b.$('input[name="title"]').value, "Mi título");
    click(b.w, b.$("[data-ed-act=discard]"));
    assert.equal(rec(b).ctl.getText(), "");
    assert.equal(b.w.Verba.storage.draft("entry:new"), null);
  });

  await test("un refresco de la app mientras se escribe no destruye el editor", async () => {
    const b = await boot();
    click(b.w, b.$('[data-act="newEntry"]'));
    await until(() => b.$('.vedit[data-state="ready"]'));
    rec(b).ctl.exec("insert", "no me pierdas");
    b.w.Verba.app.refresh();
    await sleep(40);
    assert.equal(rec(b).ctl.getText(), "no me pierdas");
  });

  await test("editar un escrito antiguo (texto plano) dentro de su transición conserva líneas y espacios; guarda doc", async () => {
    const b = await boot({ seed: { "verba.v2.entries": [OLD_ENTRY("e-pub", "public")] } });
    b.w.Verba.app.setView("library"); await sleep(30); { const m = b.$('[data-act="lib"][data-id="mine"]'); if (m) { click(b.w, m); await sleep(30); } }
    const btn = b.$('[data-act="edit"][data-id="e-pub"]');
    assert.ok(btn, "botón Editar visible");
    click(b.w, btn);
    await until(() => b.$('.vedit[data-state="ready"]'));
    assert.ok(b.$(".edit-status").textContent.includes("anterior al editor"), b.$(".edit-status").textContent);
    assert.equal(rec(b).ctl.getText(), "Verso uno\nVerso dos\n\n  con sangría");
    rec(b).ctl.exec("insert", " ✨");
    submit(b.w, b.$('form[data-form="entry"]'));
    await sleep(30);
    const e = ls(b.w, "verba.v2.entries").find((x) => x.id === "e-pub");
    assert.ok(e.text.startsWith("Verso uno\nVerso dos\n\n  con sangría") || e.text.includes("Verso uno\nVerso dos"), e.text);
    assert.ok(e.doc && e.editedAt);
    assert.equal(e.publishedAt, e.createdAt); assert.equal(e.legacy, true);
  });

  await test("tras vencer la transición: sin botón Editar, insignia «Solo lectura» y el guardado se rechaza", async () => {
    const b = await boot({ seed: { "verba.v2.entries": [OLD_ENTRY("e-pub", "public")] }, skew: 0 });
    b.w.Verba.app.setView("library"); await sleep(30); { const m = b.$('[data-act="lib"][data-id="mine"]'); if (m) { click(b.w, m); await sleep(30); } }
    assert.ok(b.$('[data-act="edit"][data-id="e-pub"]'));
    b.w.__skew = 8 * DAY;
    b.w.Verba.app.refresh(); await sleep(30);
    assert.ok(!b.$('[data-act="edit"][data-id="e-pub"]'), "sin botón Editar");
    assert.ok(b.$$("[data-editstat]").some((el) => el.textContent === "Solo lectura"));
    assert.equal(b.w.Verba.storage.updateEntry("e-pub", { text: "forzado" }), null);
  });

  await test("formulario abierto cuando vence el plazo: el aviso cambia y el guardado se rechaza sin perder el texto", async () => {
    const b = await boot();
    const e = b.w.Verba.storage.addEntry({ kind: "reflection", type: "reflexion", text: "recién publicado", visibility: "public", authorName: "Tú" });
    b.w.Verba.app.setView("library"); await sleep(30); { const m = b.$('[data-act="lib"][data-id="mine"]'); if (m) { click(b.w, m); await sleep(30); } }
    click(b.w, b.$('[data-act="edit"][data-id="' + e.id + '"]'));
    await until(() => b.$('.vedit[data-state="ready"]'));
    assert.ok(b.$(".edit-status").textContent.includes("Puedes editarlo hasta"));
    rec(b).ctl.exec("insert", " + cambios");
    b.w.__skew = 31 * MIN;
    submit(b.w, b.$('form[data-form="entry"]'));
    await sleep(30);
    assert.equal(b.w.Verba.storage.entries()[0].text, "recién publicado", "contenido intacto");
    assert.equal(b.$("#panel").hidden, false, "el panel sigue abierto");
    assert.ok(rec(b).ctl.getText().includes("+ cambios"), "el texto escrito se conserva");
    assert.ok(b.$("#toast").textContent.includes("plazo"), b.$("#toast").textContent);
  });

  await test("editor de Tertulia: solo negrita, cursiva, cita, enlace, emoji, deshacer y rehacer", async () => {
    const b = await boot();
    b.w.Verba.app.setView("tertulia"); await sleep(30);
    click(b.w, b.$('[data-act="newTopic"]'));
    await until(() => b.$('.vedit[data-state="ready"]'));
    const cmds = b.$$(".vedit__bar [data-cmd], .vedit__bar [data-pop]").map((x) => x.dataset.cmd || "pop:" + x.dataset.pop).sort();
    assert.equal(JSON.stringify(cmds), JSON.stringify(["bold", "blockquote", "italic", "link", "pop:emoji", "redo", "undo"].sort()));
    assert.ok(!b.$("[data-ed-act=preview]"), "sin vista previa en Tertulia");
  });

  await test("enlaces en Tertulia: se valida el protocolo; javascript: se rechaza; el https se guarda y se muestra seguro", async () => {
    const b = await boot();
    b.w.Verba.app.setView("tertulia"); await sleep(30);
    click(b.w, b.$('[data-act="newTopic"]'));
    await until(() => b.$('.vedit[data-state="ready"]'));
    rec(b).ctl.exec("insert", "mira esto");
    b.w.document.querySelector(".vedit__pm").focus();
    click(b.w, b.$('.vedit__bar [data-cmd="link"]'));
    const inp = b.$(".vedit__link input");
    inp.value = "javascript:alert(1)";
    inp.dispatchEvent(new b.w.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    assert.equal(b.$(".vedit__err").hidden, false, "error visible");
    assert.ok(!JSON.stringify(rec(b).ctl.getJSON()).includes("javascript"));
    inp.value = "verba.app/lecturas";
    click(b.w, b.$("[data-link-apply]"));
    assert.ok(JSON.stringify(rec(b).ctl.getJSON()).includes("https://verba.app/lecturas"));
    const f = b.$('form[data-form="topic"]');
    f.elements.title.value = "Mi tema"; f.elements.theme.selectedIndex = 1;
    submit(b.w, f); await sleep(30);
    const t = ls(b.w, "verba.v2.topics")[0];
    assert.ok(t.promptDoc && JSON.stringify(t.promptDoc).includes("https://verba.app/lecturas"));
    const html = b.w.Verba.richtext.render(t.promptDoc, "tertulia");
    assert.ok(/rel="noopener noreferrer nofollow ugc"/.test(html) && /target="_blank"/.test(html));
  });

  await test("comentarios: editor reducido compartido en Tertulia y en Comunidad; enviar, editar dentro del plazo y bloqueo", async () => {
    const b = await boot();
    const t = b.w.Verba.storage.addTopic({ title: "Tema", prompt: "", type: "libre", theme: "vida", authorName: "Tú", visibility: "public", entryIds: [] });
    b.w.Verba.app.setView("tertulia"); await sleep(30);
    click(b.w, b.$('[data-act="openTopic"][data-id="' + t.id + '"]') || b.$('[data-id="' + t.id + '"]'));
    await until(() => b.$('.reply-form .vedit[data-state="ready"]'));
    rec(b).ctl.exec("italic"); rec(b).ctl.exec("insert", "primer comentario");
    submit(b.w, b.$('form[data-form="comment"]'));
    await sleep(40);
    const c = ls(b.w, "verba.v2.comments")[0];
    assert.equal(c.text, "primer comentario"); assert.ok(JSON.stringify(c.doc).includes("italic"));
    // editar
    click(b.w, b.$('[data-act="editComment"][data-id="' + c.id + '"]'));
    await until(() => b.$('.reply-form--edit .vedit[data-state="ready"]'));
    const r2 = b.w.Verba.editor._registry.find((r) => r.host.closest(".reply-form--edit"));
    assert.equal(r2.ctl.getText(), "primer comentario");
    r2.ctl.exec("insert", " (editado)");
    submit(b.w, b.$('form[data-form="commentEdit"]'));
    await sleep(40);
    assert.ok(ls(b.w, "verba.v2.comments")[0].text.includes("(editado)") && ls(b.w, "verba.v2.comments")[0].text.includes("primer comentario"));
    assert.equal(ls(b.w, "verba.v2.comments").length, 1, "sin duplicados");
    // bloqueo
    b.w.__skew = 11 * MIN;
    b.w.Verba.app.refresh(); await sleep(40);
    assert.ok(!b.$('[data-act="editComment"]'), "sin botón tras 10 min");
    assert.equal(b.w.Verba.storage.updateComment(c.id, { text: "tarde" }), null);
  });

  await test("editar tema propio dentro del plazo y bloqueo posterior", async () => {
    const b = await boot();
    const t = b.w.Verba.storage.addTopic({ title: "Tema", prompt: "desc", type: "libre", theme: "vida", authorName: "Tú", visibility: "public", entryIds: [] });
    b.w.Verba.app.setView("tertulia"); await sleep(30);
    click(b.w, b.$('[data-id="' + t.id + '"]'));
    await sleep(40);
    const btn = b.$('[data-act="editTopic"]');
    assert.ok(btn); click(b.w, btn);
    await until(() => b.$('form[data-form="topicEdit"] .vedit[data-state="ready"]'));
    b.w.Verba.editor._registry.find((r) => r.host.closest('form[data-form="topicEdit"]')).ctl.exec("insert", " ampliada");
    const f = b.$('form[data-form="topicEdit"]'); f.elements.title.value = "Tema editado";
    submit(b.w, f); await sleep(40);
    const saved = ls(b.w, "verba.v2.topics")[0];
    assert.equal(saved.title, "Tema editado"); assert.ok(saved.prompt.includes("ampliada")); assert.ok(saved.editedAt);
    b.w.__skew = 31 * MIN;
    assert.equal(b.w.Verba.storage.updateTopic(t.id, { title: "tarde" }), null);
  });

  await test("límite de caracteres: el editor rechaza lo que supere el tope", async () => {
    const b = await boot();
    b.w.Verba.app.setView("tertulia"); await sleep(30);
    click(b.w, b.$('[data-act="newTopic"]'));
    await until(() => b.$('.vedit[data-state="ready"]'));
    rec(b).ctl.exec("insert", "x".repeat(500));
    rec(b).ctl.exec("insert", "yyy");
    assert.equal(rec(b).ctl.getText().length, 500);
  });

  await test("primera carga sin conexión: el editor cae a texto simple, se puede escribir y guardar; se puede reintentar", async () => {
    const b = await boot({ offline: true });
    click(b.w, b.$('[data-act="newEntry"]'));
    await until(() => b.$('.vedit[data-state="plain"]'));
    assert.ok(b.$(".vedit__notice").textContent.includes("sin conexión"));
    const ta = b.$("textarea.vedit__fallback"); ta.value = "escrito sin editor";
    const f = fillEntry(b, b.w); f.elements.visibility.value = "private";
    submit(b.w, f); await sleep(30);
    const es = ls(b.w, "verba.v2.entries");
    assert.equal(es.length, 1); assert.equal(es[0].text, "escrito sin editor"); assert.equal(es[0].doc, null);
  });

  await test("sin conexión, un escrito con formato NO se edita en texto simple (se evita perder el formato)", async () => {
    const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "con ", marks: [{ type: "bold" }] }, { type: "text", text: "formato" }] }] };
    const seed = { "verba.v2.entries": [{ ...OLD_ENTRY("e-doc", "private"), text: "con formato", doc }] };
    const b = await boot({ seed, offline: true });
    b.w.Verba.app.setView("library"); await sleep(30); { const m = b.$('[data-act="lib"][data-id="drafts"]'); if (m) { click(b.w, m); await sleep(30); } }
    click(b.w, b.$('[data-act="edit"][data-id="e-doc"]'));
    await until(() => b.$('.vedit[data-state="plain"]'));
    assert.equal(b.$("textarea.vedit__fallback").readOnly, true);
    submit(b.w, b.$('form[data-form="entry"]')); await sleep(30);
    assert.equal(JSON.stringify(ls(b.w, "verba.v2.entries")[0].doc), JSON.stringify(doc), "el formato sigue intacto");
  });

  await test("contenido enriquecido se muestra formateado en la biblioteca; el escrito antiguo se sigue viendo igual", async () => {
    const doc = { type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Titular" }] }, { type: "paragraph", content: [{ type: "text", text: "negrita", marks: [{ type: "bold" }] }, { type: "text", text: " <b>x</b>" }] }] };
    const seed = { "verba.v2.entries": [{ ...OLD_ENTRY("e-doc", "private"), text: "Titular\nnegrita <b>x</b>", doc }, OLD_ENTRY("e-old", "private")] };
    const b = await boot({ seed });
    b.w.Verba.app.setView("library"); await sleep(30); click(b.w, b.$('[data-act="lib"][data-id="drafts"]')); await sleep(30);
    const html = b.$("#view-library").innerHTML;
    assert.ok(html.includes("<h4 class=\"rt-title\">Titular</h4>") && html.includes("<strong>negrita</strong>"), "documento con formato");
    assert.ok(html.includes("&lt;b&gt;x&lt;/b&gt;") && !html.includes("<b>x</b>"), "el texto del usuario va escapado");
    assert.ok(html.includes("Verso uno\nVerso dos\n\n  con sangría"), "escrito antiguo intacto");
  });

  await test("comentarios de un escrito en Comunidad: mismo editor reducido, envío y edición dentro del panel", async () => {
    const b = await boot();
    const e = b.w.Verba.storage.addEntry({ kind: "reflection", type: "reflexion", text: "público", visibility: "public", authorName: "Tú" });
    b.w.Verba.app.setView("community"); await sleep(40);
    click(b.w, b.$('[data-act="comments"][data-id="' + e.id + '"]'));
    await until(() => b.$('#panel .reply-form .vedit[data-state="ready"]'));
    assert.equal(b.$$("#panel .vedit__bar [data-cmd]").map((x) => x.dataset.cmd).includes("underline"), false, "reducido: sin subrayado");
    rec(b).ctl.exec("bold"); rec(b).ctl.exec("insert", "hola desde comunidad");
    submit(b.w, b.$('#panel form[data-form="comment"]')); await sleep(50);
    const c = ls(b.w, "verba.v2.comments")[0];
    assert.equal(c.targetType, "entry"); assert.ok(JSON.stringify(c.doc).includes("bold"));
    click(b.w, b.$('#panel [data-act="editComment"]'));
    await until(() => b.$('#panel .reply-form--edit .vedit[data-state="ready"]'));
    b.w.Verba.editor._registry.find((r) => r.host.closest(".reply-form--edit")).ctl.exec("insert", "¡");
    submit(b.w, b.$('#panel form[data-form="commentEdit"]')); await sleep(50);
    assert.ok(ls(b.w, "verba.v2.comments")[0].text.includes("¡"));
    assert.equal(ls(b.w, "verba.v2.comments").length, 1);
  });

  await test("accesibilidad: la barra es role=toolbar, botones con nombre accesible y el contenido es un textbox etiquetado", async () => {
    const b = await boot();
    click(b.w, b.$('[data-act="newEntry"]'));
    await until(() => b.$('.vedit[data-state="ready"]'));
    assert.equal(b.$(".vedit__bar").getAttribute("role"), "toolbar");
    assert.ok(b.$$(".vedit__bar button").every((x) => x.getAttribute("aria-label")));
    const pm = b.$(".vedit__pm");
    assert.equal(pm.getAttribute("role"), "textbox"); assert.equal(pm.getAttribute("aria-labelledby"), "f-text-label");
    assert.equal(b.$$('.vedit__bar button[tabindex="0"]').length, 1, "una sola parada de Tab en la barra");
  });

  await test("el service worker no precachea el bundle y lo guarda aparte, bajo demanda", async () => {
    const fs = await import("node:fs");
    const sw = fs.readFileSync(new URL("../../../sw.js", import.meta.url), "utf8");
    const req = sw.slice(sw.indexOf("const CORE_REQUIRED"), sw.indexOf("];", sw.indexOf("const CORE_REQUIRED")));
    assert.ok(!req.includes("vendor/") && req.includes("editor.js") && req.includes("richtext.js") && req.includes("policy.js"));
    assert.ok(sw.includes("EDITOR_CACHE") && sw.includes("k !== EDITOR_CACHE"));
  });
}

console.log("\n" + passed + " pruebas correctas, " + failed + " con fallo");
if (failed) { failures.forEach(([n, e]) => console.log("\n✗ " + n + "\n" + (e.stack || e))); process.exit(1); }
process.exit(0);
