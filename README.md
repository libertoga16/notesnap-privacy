# 📝 NoteSnap

Extensión de Chrome (Manifest V3) para **tomar notas mientras ves vídeos**:
captura el fotograma actual con su timestamp, añade una nota y expórtalo todo
como documento. 100% local, sin backend ni cuentas.

## Estructura del proyecto

```
notesnap/
├── extension/              ← LO ÚNICO que va dentro del .zip del store
│   ├── manifest.json       Manifest V3, permisos mínimos
│   ├── background.js       Service worker: captura, recorte, atajos, ExtPay
│   ├── common.js           Utilidades compartidas (URLs, timestamps, storage)
│   ├── popup/              Interfaz (HTML/CSS/JS vanilla, ES/claro/oscuro)
│   ├── icons/              Iconos 16/48/128 generados por tools/make_icons.js
│   └── lib/                Librerías locales: jsPDF, pdf-fonts, gif.js(+worker)
├── _pro_version_backup/    Copia de la versión con cobro (ExtPay) para la v1.1
├── store_assets/           Mockups 1280x800 y textos de la ficha (ES/EN)
├── tools/
│   ├── make_icons.js       Regenera los iconos PNG (node, sin dependencias)
│   └── verificar_zip.js    Valida notesnap.zip tras empaquetar
├── empaquetar.js           Crea notesnap.zip (node, sin dependencias)
├── notesnap.zip            Paquete final listo para subir al store
├── PRIVACY.md              Política de privacidad (ES/EN) — hay que alojarla
├── CHECKLIST.md            Trámites manuales, en orden
└── README.md               Este archivo
```

## Probar en local (cargar descomprimida)

1. Abre `chrome://extensions` en Chrome.
2. Activa el **Modo de desarrollador** (interruptor arriba a la derecha).
3. Pulsa **Cargar descomprimida** y selecciona la carpeta **`notesnap/extension`**
   (la que contiene `manifest.json`).
4. Abre un vídeo de YouTube, reprodúcelo y pulsa **Alt+Shift+S** o el botón
   **📸 Capturar fotograma** del popup.

> Los atajos se pueden cambiar en `chrome://extensions/shortcuts`.

## Cómo funciona la captura (decisión técnica)

No se usa `canvas.drawImage(video)` porque en vídeos cross-origin (YouTube,
CDNs de cursos) el canvas queda *tainted* y `toDataURL()` lanza una excepción.
En su lugar:

1. Se inyecta un probe (`chrome.scripting` + `activeTab`) que localiza el
   `<video>` visible más grande y devuelve su `getBoundingClientRect()`,
   `currentTime` y `devicePixelRatio`.
2. `chrome.tabs.captureVisibleTab` hace un screenshot del viewport.
3. Se recorta al rect del vídeo con `OffscreenCanvas` en el service worker y
   se comprime a JPEG (máx. 1280 px de ancho).
4. Si el recorte sale negro (contenido DRM tipo Netflix), se descarta y se
   avisa con un toast en la página.

Si el vídeo vive en un iframe (embeds de cursos), se recorta al rect del
iframe más grande, donde el reproductor ocupa normalmente todo el marco.

El GIF Pro graba 7 frames en ~3 s (2 fps): es el máximo que permite el rate
limit de `captureVisibleTab` (2 llamadas/segundo). Mantén el popup abierto
durante la grabación.

## Versión gratuita (v1)

Esta v1 es **100% gratis y sin cobro**: todas las funciones están desbloqueadas
para validar la idea con usuarios reales antes de monetizar.

- Captura de fotograma + notas ilimitadas.
- Exportar a **Markdown** (.md) con imágenes embebidas.
- Exportar a **PDF** con diseño editorial (jsPDF + Roboto incrustada, local).
- **GIF** de ~3 s del vídeo (gif.js local, 2 fps por el rate limit de Chrome).
- Captura con nota rápida (Alt+Shift+N).

### Añadir Pro después

La versión con el cobro ya integrado (ExtPay) está guardada en
**`_pro_version_backup/`**. El plan para monetizar sin quitar funciones a los
usuarios actuales está en [CHECKLIST.md](CHECKLIST.md), sección
"Añadir Pro después".

### El PDF y las fuentes

El PDF usa Roboto (subconjunto Latín) incrustada en
[`extension/lib/pdf-fonts.js`](extension/lib/pdf-fonts.js). Es necesario porque
las fuentes por defecto de jsPDF (Helvetica) **no dibujan tildes, ñ ni ¿¡**. Se
regenera con:

```bash
node tools/make_pdf_fonts.js   # desde tools/fonts/*.ttf (no van en el zip)
```

## Regenerar iconos y zip

```bash
node tools/make_icons.js     # regenera extension/icons/*.png
node empaquetar.js           # crea notesnap.zip solo con extension/
node tools/verificar_zip.js  # valida el zip (entradas + manifest + recursos)
```

## Capturas para la ficha del store (1280x800)

1. Abre `store_assets/mockup1_popup.html` y `mockup2_export.html` en Chrome.
2. DevTools (F12) → `Ctrl+Shift+M` (modo dispositivo) → dimensiones **1280×800**.
3. Menú `⋮` del panel de dispositivo → **Capture screenshot** (o
   `Ctrl+Shift+P` → "Capture screenshot"). Se descarga el PNG exacto.

## Límites conocidos

- `chrome.storage.local` tiene ~10 MB de cuota: las capturas se comprimen a
  JPEG, pero si se llena, la extensión avisa para exportar y borrar. (Si algún
  día hace falta más, añadir el permiso `unlimitedStorage`.)
- No funciona en páginas restringidas (`chrome://`, Chrome Web Store) ni puede
  capturar contenido DRM (sale negro por diseño del navegador).
