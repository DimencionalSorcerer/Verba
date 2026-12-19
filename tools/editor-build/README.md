# Compilación del motor del editor

`vendor/verba-editor.js` es el único archivo de terceros de Verba: Tiptap 3.35.3 (ProseMirror), compilado
con esbuild en un solo archivo IIFE. **La app no necesita Node para ejecutarse**; esto solo sirve para
reproducir o actualizar el bundle.

```bash
cd tools/editor-build
npm ci            # instala las versiones exactas de package-lock.json
npm run build     # regenera ../../vendor/verba-editor.js y verba-editor.meta.json
npm test          # 48 pruebas (richtext, política, storage y editor real en jsdom)
```

Fijado: versiones exactas en `package.json`, `package-lock.json` y esbuild `0.25.12`. El código propio del
motor está en `src/engine.js` (perfiles, tope de caracteres, enlaces validados con `Verba.richtext.safeUrl`).

## Si recompilas el bundle
1. Sube `?v=` en `ENGINE_SRC` (`editor.js`).
2. Sube `EDITOR_CACHE` (`sw.js`) y `CACHE`.
3. Ejecuta `npm test`.

## Licencias
Tiptap y ProseMirror: MIT (el encabezado del bundle lo indica).
