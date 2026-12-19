# Sistema de edición de Verba (v3 del esquema)

## Arquitectura
| Pieza | Archivo | Se carga |
|---|---|---|
| Formato, sanitización, texto plano y render seguro | `richtext.js` | siempre (pequeño) |
| Política de ventanas de edición (única configuración) | `policy.js` | siempre |
| Datos: campos nuevos, escritura confirmada, migración, borradores | `storage.js` | siempre |
| Interfaz del editor (barra, menús, contadores, borradores, vista previa) | `editor.js` | siempre |
| Motor Tiptap/ProseMirror (~391 KB, ~125 KB gzip) | `vendor/verba-editor.js` | **solo al abrir un editor** |

Un solo motor, dos perfiles (`escritos` y `tertulia`) definidos en `richtext.js` (qué se acepta) y
`src/engine.js` (qué extensiones se activan). El mismo editor reducido sirve a Tertulia (temas y comentarios)
y a los comentarios de Comunidad.

## Datos y compatibilidad
- Claves existentes intactas. Única clave nueva: `verba.v2.drafts` (borradores; no entra en el respaldo).
- `text` sigue siendo texto plano y se **deriva** del documento: Hoy, buscar, copiar e imagen compartida no cambian.
- Campos nuevos opcionales: `doc` (entries, comments), `promptDoc` (topics), `publishedAt`, `editedAt`, `legacy`.
- Escritos antiguos (sin `doc`) se ven y se editan desde `text`: una línea = un párrafo (ida y vuelta exacta).
- `SCHEMA_VERSION` = 3. Un respaldo v2 se importa sin cambios.
- Migración aditiva y reversible: si falla una escritura se restauran los valores originales.

## Ventanas de edición
Alternativa elegida: **A, plazo fijo desde la primera publicación** (30 min escritos y temas, 10 min comentarios).
- B (se reinicia con cada edición) permite editar indefinidamente: descartada.
- C (ventana fija sin reinicio) equivale a A; A se elige por su regla simple, verificable en servidor.
- `publishedAt` se fija una vez; despublicar y republicar no lo reinicia.
- Escritos públicos anteriores al editor: un único plazo de 7 días desde la migración (`meta.editMigration`).
- Borradores nunca publicados: sin límite.
- Vencido el plazo: solo lectura (eliminar sigue permitido). Se comprueba al abrir y al guardar, en `storage.js`.

## Qué protege el cliente y qué NO
**Sí (cliente):** sanitización por lista blanca al guardar, cargar e importar; render por construcción con
escape (nunca HTML del usuario); enlaces solo `http/https/mailto`, con `rel="noopener noreferrer nofollow ugc"`;
tope de caracteres y de tamaño; metadatos de publicación inmutables desde las funciones de edición;
guardado confirmado con lectura de vuelta; importación que no reescribe contenido ya bloqueado.

**No (requiere servidor):** quien controle el dispositivo puede cambiar el reloj, editar `localStorage` o
manipular el código. No existe autor verificable (`u-local` es constante). **La ventana de edición es una regla de
funcionamiento local, no una protección.** Contrato para Supabase en `Verba.policy.SERVER_CONTRACT`
(RLS/trigger con `now() <= published_at + ventana`, `author_id = auth.uid()`, campos inmutables).

## Para la auditoría de seguridad
1. Revisar `richtext.sanitize` / `render` (única frontera con contenido de usuario) y `safeUrl`.
2. `data-doc` se inserta escapado en atributos; comprobar que no hay otro uso de `innerHTML` con datos de usuario.
3. Recomendado (fuera de alcance): una CSP (`script-src 'self'`) en `index.html`/cabeceras; el bundle es un archivo propio, sin `eval`.
4. Importación de respaldos: límites de tamaño ya existentes + sanitización nueva.
5. Cuando exista backend: replicar `policy.status`, la sanitización y los límites en el servidor.
