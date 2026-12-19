/* ==========================================================================
   Verba · data.js
   Esquema de datos, catálogo base y datos de ejemplo (mock).
   Sin dependencias. Expone window.Verba.data. No toca el DOM ni localStorage
   (eso es trabajo de storage.js).
   ========================================================================== */

/* --------------------------------------------------------------------------
   ESQUEMA (JSDoc). Las fechas son ISO 8601 en UTC; los ids son strings
   estables que nunca se reutilizan. Todo es JSON puro: lo que hoy vive en
   localStorage se podrá enviar tal cual a un backend.

   @typedef {"poem"|"philosophy"|"quote"|"reflection"} EntryKind
   @typedef {"private"|"public"} Visibility
   @typedef {"none"|"candidate"|"featured"} DailyStatus

   @typedef {Object} Entry            Una lectura: del catálogo, propia o de la comunidad.
   @property {string}      id            "p-001" (catálogo) · "e-m01" (mock) · "e-<tiempo>" (creada en el dispositivo)
   @property {string=}     legacyId      Id de la versión anterior ("b0"…"b56"); solo para migrar favoritos de "fav2"
   @property {EntryKind}   kind
   @property {string=}     title         Opcional; lo usan sobre todo las reflexiones
   @property {string}      text          Contenido; los saltos de línea (\n) se respetan al mostrarlo
   @property {string}      authorName    Quién escribió el texto (Machado, Lucía, "Tú")
   @property {string}      source        Obra de origen ("" si no aplica)
   @property {string}      publishedBy   Id de quien lo publicó en Verba: "verba" (catálogo) o un User.id
   @property {string}      createdAt
   @property {Visibility}  visibility    "private" solo lo ve su dueño; "public" aparece en Comunidad
   @property {boolean}     dailyCandidate  Su dueño acepta que se considere para "Hoy"
   @property {DailyStatus} dailyStatus   Flujo editorial: none → candidate → featured.
                                         Invariante: si no es "none", dailyCandidate es true y visibility es "public"
   @property {number}      savedCount    Cuántas personas la guardaron (la cuenta real llegará con el backend)
   @property {string[]}    tags          En minúsculas, sin "#"
   @property {string=}     type          (v2) Tipo de escrito (WRITING_TYPES). Si falta, se deriva de "kind" con LEGACY_TYPE
   @property {string[]=}   genres        (v2) Géneros literarios, hasta 3
   @property {string[]=}   themes        (v2) Temáticas, hasta 3
   @property {number=}     likeCount     (v2) Me gusta de otras personas (el propio va aparte, en storage)
   @property {Object|null=} doc          (v3) Contenido enriquecido (JSON, ver richtext.js). "text" es siempre su proyección en texto plano
   @property {string=}     publishedAt   (v3) Primera publicación (ISO); se fija una vez y no se reinicia. Vacío = nunca publicado
   @property {string=}     editedAt      (v3) Último cambio de contenido (ISO); vacío = sin ediciones
   @property {boolean=}    legacy        (v3) Publicado antes del editor: su plazo de edición es la transición única de 7 días
   @property {"classic"|"community"=} origin  (v3.1) Procedencia de la lectura: obra clásica o de dominio público, o escrito de una
                                         persona de Verba. Opcional: si falta se deriva de publishedBy (catálogo → classic, el resto → community)
   @property {string=}     honor         (v3.1) Distinción editorial que muestra Hoy junto a la categoría (p. ej. "Selección Nacional").
                                         Solo existe si se asigna de verdad; nunca se genera sola

   @typedef {Object} Comment          Comentario sobre una lectura o una tertulia; admite un nivel de respuestas.
   @property {string}      id
   @property {"entry"|"topic"} targetType
   @property {string}      targetId      Entry.id o DebateTopic.id
   @property {string|null} parentId      null = comentario principal; si no, id del comentario al que responde
   @property {string}      authorName
   @property {string}      publishedBy   User.id
   @property {string}      text
   @property {Object|null=} doc          (v3) Contenido enriquecido; "text" es su proyección
   @property {string=}     editedAt      (v3)
   @property {string}      createdAt

   @typedef {Object} DebateTopic      Tema de tertulia / opinión.
   @property {string}      id
   @property {string}      title         La pregunta, en una línea
   @property {string}      prompt        Contexto breve para abrir la conversación (texto plano)
   @property {Object|null=} promptDoc    (v3) Descripción enriquecida; "prompt" es su proyección
   @property {string=}     editedAt      (v3)
   @property {string}      authorName
   @property {string}      publishedBy
   @property {string}      createdAt
   @property {Visibility}  visibility
   @property {"open"|"closed"} status    "closed" conserva el hilo pero no admite comentarios nuevos
   @property {string[]}    entryIds      Lecturas relacionadas (Entry.id)
   @property {string[]}    tags
   @property {string=}     type          (v2) Tipo de conversación (CONV_TYPES); vacío = "libre"
   @property {string=}     theme         (v2) Categoría temática (CONV_THEMES)
   @property {boolean=}    resolved      (v2) Marcada como resuelta por su autor

   @typedef {Object} User             Perfil mínimo; en local solo existe LOCAL_USER_ID.
   @property {string}      id
   @property {string}      name
   -------------------------------------------------------------------------- */

(function (root) {
  "use strict";

  var V = (root.Verba = root.Verba || {});

  var SCHEMA_VERSION = 3;            // v3: editor enriquecido (doc, publishedAt, editedAt, legacy)
  var LOCAL_USER_ID = "u-local";            // el backend lo reemplazará por el id de la sesión
  var CATALOG_PUBLISHER = "verba";
  var CATALOG_DATE = "2026-12-01T00:00:00.000Z";

  var KINDS = { poem: "Poema", philosophy: "Filosofía", quote: "Frase", reflection: "Reflexión" };
  var LEGACY_KIND = { p: "poem", f: "philosophy", x: "quote" };   // códigos "c" de la versión anterior
  var VISIBILITY = ["private", "public"];
  var DAILY_STATUS = ["none", "candidate", "featured"];

  /* --------------------------------------------------------------------------
     CLASIFICACIÓN (Etapa 2). Pares [clave, etiqueta]; la clave es lo que se guarda.
     Comunidad: tipo de escrito (obligatorio en publicaciones nuevas), géneros y
     temáticas (varios). Tertulia: tipo de conversación y categoría temática.
     El campo antiguo "kind" no cambia: Hoy y «Compartir imagen» siguen usándolo.
     -------------------------------------------------------------------------- */
  var WRITING_TYPES = [["poesia", "Poesía"], ["relato", "Relato"], ["cuento", "Cuento"], ["microrrelato", "Microrrelato"],
    ["reflexion", "Reflexión"], ["ensayo", "Ensayo"], ["carta", "Carta"], ["pensamiento", "Pensamiento"],
    ["prosa", "Prosa"], ["diario", "Diario"], ["cronica", "Crónica"], ["experimental", "Experimental"]];
  var GENRES = [["romance", "Romance"], ["drama", "Drama"], ["fantasia", "Fantasía"], ["ciencia-ficcion", "Ciencia ficción"],
    ["terror", "Terror"], ["misterio", "Misterio"], ["filosofia", "Filosofía"], ["existencialismo", "Existencialismo"],
    ["satira", "Sátira"], ["lirica", "Lírica"]];
  var LIT_THEMES = [["amor", "Amor"], ["desamor", "Desamor"], ["duelo", "Duelo"], ["soledad", "Soledad"], ["identidad", "Identidad"],
    ["esperanza", "Esperanza"], ["superacion", "Superación"], ["nostalgia", "Nostalgia"], ["sociedad", "Sociedad"], ["ciencia", "Ciencia"],
    ["historia", "Historia"], ["psicologia", "Psicología"], ["educacion", "Educación"], ["etica", "Ética"], ["naturaleza", "Naturaleza"],
    ["tiempo", "Tiempo"], ["memoria", "Memoria"]];
  var CONV_TYPES = [["debate", "Debate"], ["pregunta", "Pregunta abierta"], ["reflexion-colectiva", "Reflexión colectiva"],
    ["intercambio", "Intercambio de ideas"], ["recomendaciones", "Recomendaciones"], ["experiencias", "Experiencias"],
    ["analisis", "Análisis"], ["libre", "Conversación libre"]];
  var CONV_THEMES = [["literatura", "Literatura"], ["filosofia", "Filosofía"], ["ciencia", "Ciencia"], ["arte", "Arte"], ["historia", "Historia"],
    ["sociedad", "Sociedad"], ["psicologia", "Psicología"], ["educacion", "Educación"], ["tecnologia", "Tecnología"],
    ["experiencias-personales", "Experiencias personales"], ["cultura-general", "Cultura general"]];
  /* Escritos anteriores sin "type": se muestran con el tipo equivalente (no se reescriben). */
  var LEGACY_TYPE = { poem: "poesia", philosophy: "reflexion", quote: "pensamiento", reflection: "reflexion" };
  /* Al elegir un tipo nuevo, "kind" (lo que usa Hoy) se deriva de él. */
  var TYPE_KIND = { poesia: "poem", pensamiento: "quote" };   // el resto → "reflection"
  var LEN_BOUNDS = { short: 200, medium: 500 };               // caracteres: corto ≤200 · mediano ≤500 · largo >500

  /* Construye una Entry del catálogo con los valores por defecto. */
  function catalogEntry(kind, row) {
    return {
      id: row[0],
      legacyId: row[1],
      kind: kind,
      title: "",
      text: row[4],
      authorName: row[2],
      source: row[3],
      publishedBy: CATALOG_PUBLISHER,
      createdAt: CATALOG_DATE,
      visibility: "public",
      dailyCandidate: true,
      dailyStatus: "candidate",
      savedCount: 0,
      tags: [],
      origin: "classic"
    };
  }

  /* --------------------------------------------------------------------------
     CATÁLOGO BASE  ·  [id, legacyId, autor, obra, texto]
     Los ids se escriben a mano y no dependen del orden: se puede reordenar o
     insertar sin romper favoritos. Los nuevos siguen la serie (p-021, f-026…).
     -------------------------------------------------------------------------- */
  var POEMS = [
    ["p-001", "b0", "Antonio Machado", "Proverbios y cantares", "Caminante, no hay camino,\nse hace camino al andar."],
    ["p-002", "b1", "Antonio Machado", "Proverbios y cantares", "Hoy es siempre todavía."],
    ["p-003", "b2", "Antonio Machado", "Proverbios y cantares", "Converso con el hombre que siempre va conmigo."],
    ["p-004", "b3", "Gustavo Adolfo Bécquer", "Rima IV", "Podrá no haber poetas;\npero siempre habrá poesía."],
    ["p-005", "b4", "Gustavo Adolfo Bécquer", "Rima XXI", "¿Qué es poesía?\n…\nPoesía… eres tú."],
    ["p-006", "b5", "Gustavo Adolfo Bécquer", "Rima LIII", "Volverán las oscuras golondrinas\nen tu balcón sus nidos a colgar."],
    ["p-007", "b6", "Rubén Darío", "Canción de otoño en primavera", "Juventud, divino tesoro,\n¡ya te vas para no volver!"],
    ["p-008", "b7", "Rubén Darío", "Lo fatal", "Ser y no saber nada,\ny ser sin rumbo cierto."],
    ["p-009", "b8", "Rubén Darío", "Sonatina", "La princesa está triste…\n¿Qué tendrá la princesa?"],
    ["p-010", "b9", "Jorge Manrique", "Coplas por la muerte de su padre", "Nuestras vidas son los ríos\nque van a dar en la mar."],
    ["p-011", "b10", "Pedro Calderón de la Barca", "La vida es sueño", "Que toda la vida es sueño,\ny los sueños, sueños son."],
    ["p-012", "b11", "Francisco de Quevedo", "Amor constante más allá de la muerte", "Polvo serán, mas polvo enamorado."],
    ["p-013", "b12", "Federico García Lorca", "Romance sonámbulo", "Verde que te quiero verde.\nVerde viento. Verdes ramas."],
    ["p-014", "b13", "José Martí", "Versos sencillos", "Cultivo una rosa blanca\nen julio como en enero,\npara el amigo sincero\nque me da su mano franca."],
    ["p-015", "b14", "José Martí", "Versos sencillos", "Con los pobres de la tierra\nquiero yo mi suerte echar."],
    ["p-016", "b15", "Sor Juana Inés de la Cruz", "Redondillas", "Hombres necios que acusáis\na la mujer sin razón."],
    ["p-017", "b16", "Garcilaso de la Vega", "Soneto XXIII", "Coged de vuestra alegre primavera\nel dulce fruto, antes que el tiempo airado."],
    ["p-018", "b17", "José de Espronceda", "Canción del pirata", "Que es mi barco mi tesoro,\nque es mi dios la libertad."],
    ["p-019", "b18", "José Asunción Silva", "Nocturno", "Una noche, una noche toda llena de murmullos."],
    ["p-020", "b19", "Lope de Vega", "Rimas", "Desmayarse, atreverse, estar furioso,\náspero, tierno, liberal, esquivo."],
    ["p-021", "", "Antonio Machado", "A un olmo seco", "Al olmo viejo, hendido por el rayo\ny en su mitad podrido,\ncon las lluvias de abril y el sol de mayo\nalgunas hojas verdes le han salido."],
    ["p-022", "", "Antonio Machado", "Retrato", "Mi infancia son recuerdos de un patio de Sevilla,\ny un huerto claro donde madura el limonero."],
    ["p-023", "", "Gustavo Adolfo Bécquer", "Rima XXIII", "Por una mirada, un mundo;\npor una sonrisa, un cielo;\npor un beso... ¡yo no sé\nqué te diera por un beso!"],
    ["p-024", "", "Gustavo Adolfo Bécquer", "Rima XXXVIII", "Los suspiros son aire y van al aire.\nLas lágrimas son agua y van al mar.\nDime, mujer: cuando el amor se olvida,\n¿sabes tú adónde va?"],
    ["p-025", "", "Rubén Darío", "Cantos de vida y esperanza", "Yo soy aquel que ayer no más decía\nel verso azul y la canción profana,\nen cuya noche un ruiseñor había\nque era alondra de luz por la mañana."],
    ["p-026", "", "José Martí", "Versos sencillos", "Yo soy un hombre sincero\nde donde crece la palma,\ny antes de morirme quiero\necharse mis versos del alma."],
    ["p-027", "", "José Martí", "Dos patrias", "Dos patrias tengo yo: Cuba y la noche.\n¿O son una las dos?"],
    ["p-028", "", "Jorge Manrique", "Coplas por la muerte de su padre", "Recuerde el alma dormida,\navive el seso y despierte,\ncontemplando\ncómo se pasa la vida,\ncómo se viene la muerte\ntan callando."],
    ["p-029", "", "Fray Luis de León", "Oda a la vida retirada", "¡Qué descansada vida\nla del que huye el mundanal ruïdo,\ny sigue la escondida\nsenda por donde han ido\nlos pocos sabios que en el mundo han sido!"],
    ["p-030", "", "San Juan de la Cruz", "Noche oscura", "En una noche oscura,\ncon ansias, en amores inflamada,\n¡oh dichosa ventura!,\nsalí sin ser notada,\nestando ya mi casa sosegada."],
    ["p-031", "", "Santa Teresa de Jesús", "Vivo sin vivir en mí", "Vivo sin vivir en mí,\ny tan alta vida espero,\nque muero porque no muero."],
    ["p-032", "", "Luis de Góngora", "Letrilla", "Ándeme yo caliente\ny ríase la gente."],
    ["p-033", "", "Amado Nervo", "En paz", "Amé, fui amado, el sol acarició mi faz.\n¡Vida, nada me debes! ¡Vida, estamos en paz!"],
    ["p-034", "", "José Hernández", "Martín Fierro", "Los hermanos sean unidos,\nporque esa es la ley primera;\ntengan unión verdadera\nen cualquier tiempo que sea,\nporque si entre ellos pelean\nlos devoran los de afuera."],
    ["p-035", "", "Federico García Lorca", "Romance de la luna, luna", "La luna vino a la fragua\ncon su polisón de nardos.\nEl niño la mira, mira.\nEl niño la está mirando."]
  ];

  var PHILOSOPHY = [
    ["f-001", "b20", "Séneca", "Sobre la brevedad de la vida", "No es que tengamos poco tiempo, sino que perdemos mucho."],
    ["f-002", "b21", "Séneca", "Cartas a Lucilio", "Sufrimos más a menudo en la imaginación que en la realidad."],
    ["f-003", "b22", "Séneca", "Cartas a Lucilio", "Ningún viento es favorable para quien no sabe adónde va."],
    ["f-004", "b23", "Séneca", "Sobre la brevedad de la vida", "La vida, si sabes usarla, es larga."],
    ["f-005", "b24", "Marco Aurelio", "Meditaciones", "El alma se tiñe del color de sus pensamientos."],
    ["f-006", "b25", "Marco Aurelio", "Meditaciones", "Lo que no beneficia al enjambre, no beneficia a la abeja."],
    ["f-007", "b26", "Marco Aurelio", "Meditaciones", "Lo que se interpone en el camino se convierte en el camino."],
    ["f-008", "b27", "Epicteto", "Enquiridión", "No nos afectan las cosas, sino la opinión que tenemos de ellas."],
    ["f-009", "b28", "Epicteto", "Enquiridión", "Hay cosas que dependen de nosotros y otras que no dependen de nosotros."],
    ["f-010", "b29", "Sócrates", "Apología, de Platón", "Una vida sin examen no merece ser vivida."],
    ["f-011", "b30", "Platón", "La República", "El comienzo es la parte más importante de cualquier trabajo."],
    ["f-012", "b31", "Heráclito", "Fragmentos", "Nadie se baña dos veces en el mismo río."],
    ["f-013", "b32", "Aristóteles", "Metafísica", "Todos los seres humanos desean por naturaleza saber."],
    ["f-014", "b33", "Friedrich Nietzsche", "Crepúsculo de los ídolos", "Quien tiene un porqué para vivir puede soportar casi cualquier cómo."],
    ["f-015", "b34", "Friedrich Nietzsche", "La gaya ciencia", "Llega a ser el que eres."],
    ["f-016", "b35", "Friedrich Nietzsche", "Crepúsculo de los ídolos", "Sin música, la vida sería un error."],
    ["f-017", "b36", "Blaise Pascal", "Pensamientos", "El corazón tiene razones que la razón no conoce."],
    ["f-018", "b37", "Blaise Pascal", "Pensamientos", "El hombre no es más que una caña, la más débil de la naturaleza; pero es una caña pensante."],
    ["f-019", "b38", "Michel de Montaigne", "Ensayos", "Mi oficio y mi arte es vivir."],
    ["f-020", "b39", "Immanuel Kant", "¿Qué es la Ilustración?", "Atrévete a saber."],
    ["f-021", "b40", "Baruch Spinoza", "Tratado político", "No reír, no llorar, no detestar, sino comprender."],
    ["f-022", "b41", "René Descartes", "Discurso del método", "Pienso, luego existo."],
    ["f-023", "b42", "Voltaire", "Cándido", "Hay que cultivar nuestro jardín."],
    ["f-024", "b43", "Lao Tse", "Tao Te Ching", "Un viaje de mil millas comienza con el primer paso."],
    ["f-025", "b44", "Confucio", "Analectas", "Aprender sin pensar es inútil; pensar sin aprender, peligroso."],
    ["f-026", "", "Séneca", "Sobre la brevedad de la vida", "Toda la vida hay que aprender a vivir."],
    ["f-027", "", "Marco Aurelio", "Meditaciones", "La mejor venganza es no parecerse a quien te hizo daño."],
    ["f-028", "", "Marco Aurelio", "Meditaciones", "Si no es correcto, no lo hagas; si no es verdad, no lo digas."],
    ["f-029", "", "Epicteto", "Disertaciones", "Es imposible que alguien aprenda lo que cree que ya sabe."],
    ["f-030", "", "Epicteto", "Disertaciones", "Primero dite a ti mismo qué quieres ser; después haz lo que tengas que hacer."],
    ["f-031", "", "Aristóteles", "Política", "El ser humano es, por naturaleza, un animal social."],
    ["f-032", "", "Confucio", "Analectas", "No hagas a otros lo que no quieras que te hagan a ti."],
    ["f-033", "", "Michel de Montaigne", "Ensayos", "¿Qué sé yo?"],
    ["f-034", "", "Baruch Spinoza", "Ética", "Todas las cosas excelentes son tan difíciles como raras."],
    ["f-035", "", "Friedrich Nietzsche", "Así habló Zaratustra", "Hay que tener todavía caos dentro de sí para dar a luz una estrella danzante."],
    ["f-036", "", "Immanuel Kant", "Fundamentación de la metafísica de las costumbres", "Obra de tal modo que uses la humanidad, tanto en tu persona como en la de cualquier otro, siempre como un fin y nunca solo como un medio."],
    ["f-037", "", "René Descartes", "Discurso del método", "El buen sentido es la cosa mejor repartida del mundo."],
    ["f-038", "", "Arthur Schopenhauer", "El mundo como voluntad y representación", "La vida oscila como un péndulo entre el dolor y el aburrimiento."],
    ["f-039", "", "Blaise Pascal", "Pensamientos", "Toda la desgracia de los hombres viene de una sola cosa: no saber estar quietos en una habitación."]
  ];

  var QUOTES = [
    ["x-001", "b45", "Juan Pablo Duarte", "", "Sed justos lo primero, si queréis ser felices."],
    ["x-002", "b46", "Juan Pablo Duarte", "", "Vivir sin patria es lo mismo que vivir sin honor."],
    ["x-003", "b47", "José Martí", "", "Ser cultos es el único modo de ser libres."],
    ["x-004", "b48", "José Martí", "", "Un principio justo, desde el fondo de una cueva, puede más que un ejército."],
    ["x-005", "b49", "José Martí", "", "La mejor manera de decir es hacer."],
    ["x-006", "b50", "Miguel de Cervantes", "Don Quijote de la Mancha", "El que lee mucho y anda mucho, ve mucho y sabe mucho."],
    ["x-007", "b51", "Miguel de Cervantes", "Don Quijote de la Mancha", "La verdad adelgaza y no quiebra, y siempre anda sobre la mentira como el aceite sobre el agua."],
    ["x-008", "b52", "Miguel de Cervantes", "Don Quijote de la Mancha", "Quien canta, su mal espanta."],
    ["x-009", "b53", "Baltasar Gracián", "Oráculo manual", "Lo bueno, si breve, dos veces bueno."],
    ["x-010", "b54", "Santa Teresa de Jesús", "", "Nada te turbe, nada te espante, todo se pasa."],
    ["x-011", "b55", "Santiago Ramón y Cajal", "", "Todo hombre puede ser, si se lo propone, escultor de su propio cerebro."],
    ["x-012", "b56", "Simón Bolívar", "Discurso de Angostura", "Moral y luces son nuestras primeras necesidades."],
    ["x-013", "", "Miguel de Cervantes", "Don Quijote de la Mancha", "Cada uno es artífice de su ventura."],
    ["x-014", "", "Miguel de Cervantes", "Don Quijote de la Mancha", "La libertad, Sancho, es uno de los más preciosos dones que a los hombres dieron los cielos."],
    ["x-015", "", "Miguel de Cervantes", "Don Quijote de la Mancha", "No es un hombre más que otro si no hace más que otro."],
    ["x-016", "", "José Martí", "Discurso en Tampa, 1891", "Con todos, y para el bien de todos."],
    ["x-017", "", "José Martí", "", "Patria es humanidad."],
    ["x-018", "", "Antonio Machado", "Proverbios y cantares", "La verdad es la verdad, dígala Agamenón o su porquero."]
  ];

  var CATALOG = []
    .concat(POEMS.map(function (r) { return catalogEntry("poem", r); }))
    .concat(PHILOSOPHY.map(function (r) { return catalogEntry("philosophy", r); }))
    .concat(QUOTES.map(function (r) { return catalogEntry("quote", r); }));

  /* --------------------------------------------------------------------------
     MOCK (solo para probar la interfaz sin backend). Texto original e
     inventado; las personas no existen. storage.js debe poder ignorar o
     reemplazar todo este bloque cuando haya servidor.
     -------------------------------------------------------------------------- */
  var MOCK_USERS = [
    { id: LOCAL_USER_ID, name: "Tú" },
    { id: "u-lucia",  name: "Lucía Peña" },
    { id: "u-andres", name: "Andrés Rojas" },
    { id: "u-marisol", name: "Marisol Báez" },
    { id: "u-tomas",  name: "Tomás Villar" }
  ];

  /* Atajos para escribir el mock sin repetir campos. */
  function ME(id, kind, type, title, text, who, uid, date, o) {
    o = o || {};
    return { id: id, kind: kind, type: type, title: title, text: text, authorName: who, source: o.source || "", publishedBy: uid,
      createdAt: date, visibility: o.vis || "public", dailyCandidate: !!o.cand, dailyStatus: o.status || "none",
      savedCount: o.saves || 0, tags: o.tags || [], genres: o.genres || [], themes: o.themes || [], likeCount: o.likes || 0, origin: "community", isMock: true };
  }
  function MT(id, title, prompt, who, uid, date, type, theme, o) {
    o = o || {};
    return { id: id, title: title, prompt: prompt, authorName: who, publishedBy: uid, createdAt: date, visibility: "public",
      status: "open", entryIds: o.entries || [], tags: o.tags || [], type: type, theme: theme, resolved: !!o.resolved, isMock: true };
  }
  function MC(id, topic, parent, who, uid, text, date, type) {
    return { id: id, targetType: type || "topic", targetId: topic, parentId: parent, authorName: who, publishedBy: uid, text: text, createdAt: date, isMock: true };
  }

  var MOCK_ENTRIES = [
    ME("e-m01", "poem", "poesia", "Lo que dejó la lluvia",
      "Llueve sobre la mesa donde no estás.\nEl café se enfría en su propia costumbre\ny yo aprendo, con paciencia de ventana,\nque esperar también es una forma de hablar.",
      "Lucía Peña", "u-lucia", "2026-12-12T21:40:00.000Z",
      { cand: true, status: "candidate", saves: 7, likes: 18, tags: ["lluvia", "ausencia"], genres: ["lirica"], themes: ["desamor", "soledad"] }),
    ME("e-m02", "reflection", "reflexion", "Leer despacio",
      "Descubrí que no leo para terminar, sino para quedarme un rato en la frase que me detuvo.\nHoy fue una sola línea y me bastó.",
      "Andrés Rojas", "u-andres", "2026-12-14T13:05:00.000Z",
      { cand: true, status: "featured", saves: 12, likes: 24, tags: ["lectura", "hábitos"], themes: ["educacion"] }),
    ME("e-m03", "quote", "pensamiento", "",
      "Las palabras que callamos también hacen ruido en la casa.",
      "Marisol Báez", "u-marisol", "2026-12-13T09:20:00.000Z",
      { saves: 3, likes: 6, tags: ["silencio"], themes: ["soledad"] }),
    ME("e-m04", "reflection", "reflexion", "Lo que sí depende de mí",
      "Epicteto separa lo que puedo cambiar de lo que no. Hoy apliqué la idea a un examen: estudié lo que podía y dejé de repasar el resultado en la cabeza.",
      "Tomás Villar", "u-tomas", "2026-12-10T18:15:00.000Z",
      { source: "Enquiridión", cand: true, status: "candidate", saves: 5, likes: 9, tags: ["estoicismo", "estudio"], genres: ["filosofia"], themes: ["educacion", "superacion"] }),
    ME("e-m05", "reflection", "diario", "Para revisar mañana",
      "Quiero volver sobre tres versos que me salieron torcidos. No hay prisa: algunos poemas necesitan dormir una noche.",
      "Tú", LOCAL_USER_ID, "2026-12-15T10:00:00.000Z", { vis: "private", tags: ["borrador"] }),
    ME("e-m06", "reflection", "microrrelato", "Último tren",
      "Dejó la maleta en el andén para que el tren la esperara. El tren no esperó. Años después, la maleta sigue ahí, esperándola a ella.",
      "Tomás Villar", "u-tomas", "2026-12-16T08:10:00.000Z",
      { saves: 6, likes: 15, tags: ["espera", "viajes"], genres: ["drama"], themes: ["desamor", "tiempo"] }),
    ME("e-m07", "reflection", "carta", "Carta a quien fui",
      "Querida yo de hace diez años: no te apures tanto. Las cosas que hoy te quitan el sueño se resolverán contigo o sin ti, pero casi nunca como imaginas. Guarda las cartas, las canciones y a quienes te quieren sin condiciones. Yo me ocupo del resto. Con cariño, la que sí llegó.",
      "Marisol Báez", "u-marisol", "2026-12-15T19:30:00.000Z",
      { saves: 9, likes: 21, tags: ["cartas", "tiempo"], themes: ["identidad", "memoria", "superacion"] }),
    ME("e-m08", "reflection", "relato", "El faro sin barcos",
      "Marta heredó un faro en una costa donde ya no pasaba ningún barco. Aun así, cada noche subía los ciento doce escalones y encendía la lámpara, porque su abuelo le había dicho que la luz no es para quien llega, sino para quien todavía no se ha ido.\nUna madrugada de tormenta, vio un punto diminuto en el mar. No era un barco: era una barca de remos con un niño que remaba sin saber hacia dónde. Marta no gritó ni bajó corriendo. Solo mantuvo la luz firme, sin parpadear, hasta que la barca tocó la arena.\n—¿Siempre estuvo encendido? —preguntó el niño.\n—Siempre —dijo ella, y por primera vez fue verdad.",
      "Andrés Rojas", "u-andres", "2026-12-11T22:00:00.000Z",
      { saves: 14, likes: 27, tags: ["faro", "noche"], genres: ["drama", "fantasia"], themes: ["soledad", "esperanza", "naturaleza"] }),
    ME("e-m09", "reflection", "ensayo", "Contra la prisa",
      "Vivimos como si leer rápido fuera leer mejor. Pero la prisa convierte los textos en trámites: se atraviesan, no se habitan. Un buen ensayo pide lo contrario, que uno se detenga a discutir con la frase, a releerla, a dudar. Quizá la lectura lenta sea una pequeña forma de resistencia en un tiempo que mide todo por minutos.",
      "Lucía Peña", "u-lucia", "2026-12-09T16:45:00.000Z",
      { saves: 8, likes: 12, tags: ["lectura", "ritmo"], genres: ["filosofia"], themes: ["tiempo", "sociedad"] }),
    ME("e-m10", "reflection", "diario", "Martes, sin lluvia",
      "Hoy no llovió y aun así me acordé de ti. Caminé hasta la esquina, compré pan y me dio por escribir esto antes de que se me olvidara el motivo.",
      "Tomás Villar", "u-tomas", "2026-12-17T07:30:00.000Z",
      { saves: 1, likes: 3, tags: ["cotidiano"], themes: ["nostalgia"] }),
    ME("e-m11", "reflection", "cuento", "La biblioteca que olvidaba",
      "En el pueblo de Almendra había una biblioteca que olvidaba un libro cada noche. Nadie sabía cuál hasta la mañana, cuando el estante amanecía con un hueco y el recuerdo del libro desaparecía también de la memoria de los lectores.\nLa bibliotecaria, doña Inés, empezó a copiar de memoria los títulos que quedaban. Descubrió que cada olvido dejaba una página en blanco al fondo de un cajón. Con los años reunió tantas que cosió con ellas un cuaderno enorme.\nCuando por fin lo abrió, las páginas ya no estaban vacías: contenían todo lo que el pueblo había olvidado, escrito con su propia letra.",
      "Marisol Báez", "u-marisol", "2026-12-08T20:15:00.000Z",
      { saves: 11, likes: 19, tags: ["pueblo", "libros"], genres: ["fantasia", "misterio"], themes: ["memoria", "historia"] })
  ];

  var MOCK_TOPICS = [
    MT("t-m01", "¿Sirve de algo un verso que todo el mundo cita?",
      "Hay versos tan repetidos que ya casi no se leen. ¿Se desgastan con el uso o ganan algo cada vez que alguien los hace suyos?",
      "Verba", CATALOG_PUBLISHER, "2026-12-08T12:00:00.000Z", "debate", "literatura", { entries: ["p-001", "p-002"], tags: ["poesía", "lectura"] }),
    MT("t-m02", "¿La filosofía consuela o incomoda?",
      "Unos la leen para calmarse; otros, para que algo se les mueva de sitio. ¿Qué esperas tú de ella?",
      "Verba", CATALOG_PUBLISHER, "2026-12-11T12:00:00.000Z", "debate", "filosofia", { entries: ["f-002", "f-014"], tags: ["filosofía", "opinión"] }),
    MT("t-m03", "¿Cómo empiezas a escribir cuando no tienes ni idea?",
      "A veces la página en blanco pesa. ¿Tienes algún truco, ritual o ejercicio para arrancar?",
      "Marisol Báez", "u-marisol", "2026-12-13T10:00:00.000Z", "pregunta", "literatura", { tags: ["escritura", "bloqueo"] }),
    MT("t-m04", "¿Estudiar con música ayuda o distrae?",
      "Me cuesta concentrarme en silencio, pero con letra no avanzo. ¿Qué les funciona a ustedes?",
      "Tomás Villar", "u-tomas", "2026-12-12T17:00:00.000Z", "pregunta", "educacion", { tags: ["estudio", "concentración"], resolved: true }),
    MT("t-m05", "El día que un poema me cambió el ánimo",
      "Cuéntanos qué leíste, dónde estabas y qué se movió. Sin análisis: solo la experiencia.",
      "Lucía Peña", "u-lucia", "2026-12-14T09:00:00.000Z", "experiencias", "experiencias-personales", { tags: ["poesía", "relatos"] }),
    MT("t-m06", "Lectura lenta de «Hoy es siempre todavía»",
      "Una sola línea de Machado. Propongo desmontarla: ¿qué hace «siempre»? ¿Y «todavía»?",
      "Andrés Rojas", "u-andres", "2026-12-16T11:00:00.000Z", "analisis", "literatura", { entries: ["p-002"], tags: ["machado"] }),
    MT("t-m07", "¿Qué estás leyendo esta semana?",
      "Tema libre para cerrar el año. Comparte lo que tengas entre manos y por qué lo elegiste.",
      "Verba", CATALOG_PUBLISHER, "2026-12-15T12:00:00.000Z", "libre", "cultura-general", { tags: ["lecturas"] })
  ];

  var MOCK_COMMENTS = [
    MC("c-m01", "t-m01", null, "Lucía Peña", "u-lucia", "Para mí se gastan cuando los uso de adorno. Si los uso para decidir algo, vuelven a estrenarse.", "2026-12-09T15:10:00.000Z"),
    MC("c-m02", "t-m01", "c-m01", "Andrés Rojas", "u-andres", "Me gusta eso de «estrenarse». A mí me pasa con \"Caminante, no hay camino\": cada vez dice algo distinto.", "2026-12-09T16:02:00.000Z"),
    MC("c-m03", "t-m01", null, "Marisol Báez", "u-marisol", "Citar es otra forma de leer en voz alta. No creo que gaste nada.", "2026-12-10T08:45:00.000Z"),
    MC("c-m04", "t-m02", null, "Tomás Villar", "u-tomas", "Consuela cuando la necesito y incomoda cuando la merezco. Rara vez al revés.", "2026-12-12T19:30:00.000Z"),
    MC("c-m05", "e-m01", null, "Marisol Báez", "u-marisol", "«Paciencia de ventana» es lo mejor del poema.", "2026-12-12T22:10:00.000Z", "entry"),
    MC("c-m06", "e-m02", null, "Lucía Peña", "u-lucia", "Yo también estoy intentando leer menos páginas y más líneas.", "2026-12-14T14:00:00.000Z", "entry"),
    MC("c-m07", "t-m03", null, "Andrés Rojas", "u-andres", "Escribo una lista de cinco cosas que vi hoy y elijo una. Casi siempre alcanza.", "2026-12-13T12:30:00.000Z"),
    MC("c-m08", "t-m03", null, "Lucía Peña", "u-lucia", "Yo copio a mano un párrafo que me guste. La mano arranca antes que la cabeza.", "2026-12-13T18:05:00.000Z"),
    MC("c-m09", "t-m04", null, "Lucía Peña", "u-lucia", "Instrumental, sí. Con letra me pierdo en la canción.", "2026-12-12T18:00:00.000Z"),
    MC("c-m10", "t-m04", null, "Andrés Rojas", "u-andres", "A mí me funciona el ruido de lluvia, no la música.", "2026-12-12T19:20:00.000Z"),
    MC("c-m11", "t-m04", null, "Marisol Báez", "u-marisol", "Depende de la tarea: para memorizar silencio, para repasar música.", "2026-12-13T08:15:00.000Z"),
    MC("c-m12", "t-m04", "c-m11", "Tomás Villar", "u-tomas", "Probé eso y me funcionó. Marco la pregunta como resuelta.", "2026-12-13T09:00:00.000Z"),
    MC("c-m13", "t-m05", null, "Tomás Villar", "u-tomas", "Un verso de Martí en una parada de autobús. Llegué distinto al trabajo.", "2026-12-14T11:40:00.000Z"),
    MC("c-m14", "t-m05", null, "Marisol Báez", "u-marisol", "Me pasó con una rima de Bécquer leída en voz baja en una sala de espera.", "2026-12-14T15:10:00.000Z"),
    MC("c-m15", "t-m07", null, "Marisol Báez", "u-marisol", "Releyendo «Don Quijote» a trocitos, un capítulo por noche.", "2026-12-15T14:00:00.000Z"),
    MC("c-m16", "t-m07", null, "Tomás Villar", "u-tomas", "Meditaciones, de Marco Aurelio. Una página y a dormir.", "2026-12-15T20:30:00.000Z"),
    MC("c-m17", "t-m07", null, "Andrés Rojas", "u-andres", "Poemas de Machado, siempre los mismos y siempre distintos.", "2026-12-16T09:45:00.000Z"),
    MC("c-m18", "t-m07", null, "Lucía Peña", "u-lucia", "Un libro de cuentos cortos para leer en el autobús.", "2026-12-16T12:00:00.000Z"),
    MC("c-m19", "e-m06", null, "Andrés Rojas", "u-andres", "La última frase lo cambia todo.", "2026-12-16T10:00:00.000Z", "entry"),
    MC("c-m20", "e-m08", null, "Lucía Peña", "u-lucia", "El «por primera vez fue verdad» me dejó pensando.", "2026-12-12T08:00:00.000Z", "entry"),
    MC("c-m21", "e-m08", null, "Tomás Villar", "u-tomas", "Muy buen ritmo. Los escalones contados son un detalle precioso.", "2026-12-12T10:20:00.000Z", "entry"),
    MC("c-m22", "e-m11", null, "Lucía Peña", "u-lucia", "Esa imagen del cuaderno cosido con olvidos es genial.", "2026-12-09T09:30:00.000Z", "entry")
  ];

  V.data = {
    SCHEMA_VERSION: SCHEMA_VERSION,
    LOCAL_USER_ID: LOCAL_USER_ID,
    CATALOG_PUBLISHER: CATALOG_PUBLISHER,
    KINDS: KINDS,
    LEGACY_KIND: LEGACY_KIND,
    VISIBILITY: VISIBILITY,
    DAILY_STATUS: DAILY_STATUS,
    WRITING_TYPES: WRITING_TYPES, GENRES: GENRES, LIT_THEMES: LIT_THEMES, CONV_TYPES: CONV_TYPES, CONV_THEMES: CONV_THEMES,
    LEGACY_TYPE: LEGACY_TYPE, TYPE_KIND: TYPE_KIND, LEN_BOUNDS: LEN_BOUNDS,
    CATALOG: CATALOG,
    MOCK: { users: MOCK_USERS, entries: MOCK_ENTRIES, topics: MOCK_TOPICS, comments: MOCK_COMMENTS }
  };
})(window);
