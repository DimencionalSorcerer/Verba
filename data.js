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

   @typedef {Object} Comment          Comentario sobre una lectura o una tertulia; admite un nivel de respuestas.
   @property {string}      id
   @property {"entry"|"topic"} targetType
   @property {string}      targetId      Entry.id o DebateTopic.id
   @property {string|null} parentId      null = comentario principal; si no, id del comentario al que responde
   @property {string}      authorName
   @property {string}      publishedBy   User.id
   @property {string}      text
   @property {string}      createdAt

   @typedef {Object} DebateTopic      Tema de tertulia / opinión.
   @property {string}      id
   @property {string}      title         La pregunta, en una línea
   @property {string}      prompt        Contexto breve para abrir la conversación
   @property {string}      authorName
   @property {string}      publishedBy
   @property {string}      createdAt
   @property {Visibility}  visibility
   @property {"open"|"closed"} status    "closed" conserva el hilo pero no admite comentarios nuevos
   @property {string[]}    entryIds      Lecturas relacionadas (Entry.id)
   @property {string[]}    tags

   @typedef {Object} User             Perfil mínimo; en local solo existe LOCAL_USER_ID.
   @property {string}      id
   @property {string}      name
   -------------------------------------------------------------------------- */

(function (root) {
  "use strict";

  var V = (root.Verba = root.Verba || {});

  var SCHEMA_VERSION = 1;
  var LOCAL_USER_ID = "u-local";            // el backend lo reemplazará por el id de la sesión
  var CATALOG_PUBLISHER = "verba";
  var CATALOG_DATE = "2026-12-01T00:00:00.000Z";

  var KINDS = { poem: "Poema", philosophy: "Filosofía", quote: "Frase", reflection: "Reflexión" };
  var LEGACY_KIND = { p: "poem", f: "philosophy", x: "quote" };   // códigos "c" de la versión anterior
  var VISIBILITY = ["private", "public"];
  var DAILY_STATUS = ["none", "candidate", "featured"];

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
      tags: []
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

  var MOCK_ENTRIES = [
    {
      id: "e-m01", kind: "poem", title: "Lo que dejó la lluvia",
      text: "Llueve sobre la mesa donde no estás.\nEl café se enfría en su propia costumbre\ny yo aprendo, con paciencia de ventana,\nque esperar también es una forma de hablar.",
      authorName: "Lucía Peña", source: "", publishedBy: "u-lucia",
      createdAt: "2026-12-12T21:40:00.000Z", visibility: "public",
      dailyCandidate: true, dailyStatus: "candidate", savedCount: 7, tags: ["lluvia", "ausencia"]
    },
    {
      id: "e-m02", kind: "reflection", title: "Leer despacio",
      text: "Descubrí que no leo para terminar, sino para quedarme un rato en la frase que me detuvo.\nHoy fue una sola línea y me bastó.",
      authorName: "Andrés Rojas", source: "", publishedBy: "u-andres",
      createdAt: "2026-12-14T13:05:00.000Z", visibility: "public",
      dailyCandidate: true, dailyStatus: "featured", savedCount: 12, tags: ["lectura", "hábitos"]
    },
    {
      id: "e-m03", kind: "quote", title: "",
      text: "Las palabras que callamos también hacen ruido en la casa.",
      authorName: "Marisol Báez", source: "", publishedBy: "u-marisol",
      createdAt: "2026-12-13T09:20:00.000Z", visibility: "public",
      dailyCandidate: false, dailyStatus: "none", savedCount: 3, tags: ["silencio"]
    },
    {
      id: "e-m04", kind: "reflection", title: "Lo que sí depende de mí",
      text: "Epicteto separa lo que puedo cambiar de lo que no. Hoy apliqué la idea a un examen: estudié lo que podía y dejé de repasar el resultado en la cabeza.",
      authorName: "Tomás Villar", source: "Enquiridión", publishedBy: "u-tomas",
      createdAt: "2026-12-10T18:15:00.000Z", visibility: "public",
      dailyCandidate: true, dailyStatus: "candidate", savedCount: 5, tags: ["estoicismo", "estudio"]
    },
    {
      id: "e-m05", kind: "reflection", title: "Para revisar mañana",
      text: "Quiero volver sobre tres versos que me salieron torcidos. No hay prisa: algunos poemas necesitan dormir una noche.",
      authorName: "Tú", source: "", publishedBy: LOCAL_USER_ID,
      createdAt: "2026-12-15T10:00:00.000Z", visibility: "private",
      dailyCandidate: false, dailyStatus: "none", savedCount: 0, tags: ["borrador"]
    }
  ];

  var MOCK_TOPICS = [
    {
      id: "t-m01",
      title: "¿Sirve de algo un verso que todo el mundo cita?",
      prompt: "Hay versos tan repetidos que ya casi no se leen. ¿Se desgastan con el uso o ganan algo cada vez que alguien los hace suyos?",
      authorName: "Verba", publishedBy: CATALOG_PUBLISHER,
      createdAt: "2026-12-08T12:00:00.000Z", visibility: "public", status: "open",
      entryIds: ["p-001", "p-002"], tags: ["poesía", "lectura"]
    },
    {
      id: "t-m02",
      title: "¿La filosofía consuela o incomoda?",
      prompt: "Unos la leen para calmarse; otros, para que algo se les mueva de sitio. ¿Qué esperas tú de ella?",
      authorName: "Verba", publishedBy: CATALOG_PUBLISHER,
      createdAt: "2026-12-11T12:00:00.000Z", visibility: "public", status: "open",
      entryIds: ["f-002", "f-014"], tags: ["filosofía", "opinión"]
    }
  ];

  var MOCK_COMMENTS = [
    { id: "c-m01", targetType: "topic", targetId: "t-m01", parentId: null,
      authorName: "Lucía Peña", publishedBy: "u-lucia",
      text: "Para mí se gastan cuando los uso de adorno. Si los uso para decidir algo, vuelven a estrenarse.",
      createdAt: "2026-12-09T15:10:00.000Z" },
    { id: "c-m02", targetType: "topic", targetId: "t-m01", parentId: "c-m01",
      authorName: "Andrés Rojas", publishedBy: "u-andres",
      text: "Me gusta eso de «estrenarse». A mí me pasa con \"Caminante, no hay camino\": cada vez dice algo distinto.",
      createdAt: "2026-12-09T16:02:00.000Z" },
    { id: "c-m03", targetType: "topic", targetId: "t-m01", parentId: null,
      authorName: "Marisol Báez", publishedBy: "u-marisol",
      text: "Citar es otra forma de leer en voz alta. No creo que gaste nada.",
      createdAt: "2026-12-10T08:45:00.000Z" },
    { id: "c-m04", targetType: "topic", targetId: "t-m02", parentId: null,
      authorName: "Tomás Villar", publishedBy: "u-tomas",
      text: "Consuela cuando la necesito y incomoda cuando la merezco. Rara vez al revés.",
      createdAt: "2026-12-12T19:30:00.000Z" },
    { id: "c-m05", targetType: "entry", targetId: "e-m01", parentId: null,
      authorName: "Marisol Báez", publishedBy: "u-marisol",
      text: "«Paciencia de ventana» es lo mejor del poema.",
      createdAt: "2026-12-12T22:10:00.000Z" },
    { id: "c-m06", targetType: "entry", targetId: "e-m02", parentId: null,
      authorName: "Lucía Peña", publishedBy: "u-lucia",
      text: "Yo también estoy intentando leer menos páginas y más líneas.",
      createdAt: "2026-12-14T14:00:00.000Z" }
  ];

  V.data = {
    SCHEMA_VERSION: SCHEMA_VERSION,
    LOCAL_USER_ID: LOCAL_USER_ID,
    CATALOG_PUBLISHER: CATALOG_PUBLISHER,
    KINDS: KINDS,
    LEGACY_KIND: LEGACY_KIND,
    VISIBILITY: VISIBILITY,
    DAILY_STATUS: DAILY_STATUS,
    CATALOG: CATALOG,
    MOCK: { users: MOCK_USERS, entries: MOCK_ENTRIES, topics: MOCK_TOPICS, comments: MOCK_COMMENTS }
  };
})(window);
