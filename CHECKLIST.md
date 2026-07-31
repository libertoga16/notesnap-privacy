# ✅ CHECKLIST — Publicar NoteSnap (versión gratuita v1)

Sigue estos pasos **en orden**. Todo lo automático ya está hecho: el código,
el `notesnap.zip` (versión 100% gratuita, sin ExtPay), los textos de la ficha
y la política de privacidad.

> 💡 Esta primera versión es gratis para validar la idea con usuarios reales.
> Cuando quieras monetizar, mira la sección "Añadir Pro después" al final.

---

## 1. Alojar la política de privacidad (URL pública)

El Web Store exige un enlace público. Con GitHub Pages (gratis):

1. Crea una cuenta/entra en <https://github.com>.
2. **New repository** → nombre: `notesnap-privacy` → Public → Create.
3. Sube el archivo [`PRIVACY.md`](PRIVACY.md) renombrado como `index.md`
   (botón **Add file → Upload files**).
4. En el repo: **Settings → Pages** → Source: `Deploy from a branch` →
   Branch: `main`, carpeta `/ (root)` → **Save**.
5. En 1–2 minutos tu política estará en:
   `https://TU_USUARIO.github.io/notesnap-privacy/`
6. Guarda esa URL: la pegarás en la ficha del store (paso 2.6).

## 2. Chrome Web Store — alta y publicación

1. Ve al **Developer Dashboard**: <https://chrome.google.com/webstore/devconsole>
   e inicia sesión con tu cuenta de Google.
2. Acepta el acuerdo de desarrollador y paga la **tasa única de 5 USD**.
3. Pulsa **+ Nuevo elemento** y sube [`notesnap.zip`](notesnap.zip).
4. Pestaña **Ficha / Store listing**: copia los textos de
   [`store_assets/ficha_store.md`](store_assets/ficha_store.md)
   (nombre, descripción corta y larga). Categoría: **Productividad**.
   Añade inglés con "Add language" y pega la versión EN.
5. Sube al menos **2 capturas 1280×800**: genera los PNG desde
   `store_assets/mockup1_popup.html` y `mockup2_export.html`
   (instrucciones en el [README](README.md), sección "Capturas para la ficha").
6. Pestaña **Privacidad / Privacy**:
   - **Single purpose**: usa el texto de `ficha_store.md`.
   - **Justificación de cada permiso**: tabla lista en `ficha_store.md`
     (solo 4 permisos, sin host: activeTab, storage, scripting, downloads).
   - **Uso de datos**: marca que NO recopilas ningún dato.
   - **URL de la política de privacidad**: la de GitHub Pages (paso 1.5).
7. Pestaña **Distribución**: visibilidad **Pública**, países: todos (o los que
   quieras).
8. Pulsa **Enviar para revisión** (Submit for review).

## 3. Después de enviar

- ⏳ La revisión puede tardar **desde unas horas o días hasta ~2 semanas**.
  Recibirás un email con la resolución.
- Si la rechazan, el email indica el motivo exacto; lo habitual es ajustar la
  justificación de permisos y reenviar.
- Para futuras actualizaciones: sube la nueva versión del zip con el campo
  `version` del manifest incrementado (`1.0.1`, `1.1.0`…) y reenvía.

---

## Añadir Pro después (v1.1, cuando quieras cobrar)

Cuando la extensión funcione y quieras monetizar, la versión con el cobro ya
integrado está guardada en la carpeta **`_pro_version_backup/`** (usa ExtPay).
El plan recomendado, para no quitar funciones a los usuarios actuales:

1. Deja **gratis para siempre** lo que ya lanzaste (captura, notas, Markdown,
   PDF, GIF).
2. Haz que el **Pro** sean funciones NUEVAS (por ejemplo: sincronización entre
   dispositivos, resúmenes con IA, exportación masiva de todas las páginas…).
3. Crea la cuenta en <https://extensionpay.com>, registra la extensión, fija el
   precio y conecta Stripe.
4. Reintegra ExtPay (tienes el código en `_pro_version_backup/`), capa solo las
   funciones nuevas, sube la v1.1 y reenvía a revisión.

> Nota: al añadir el permiso de host `extensionpay.com` en una actualización,
> el store puede pedir una nueva revisión y avisar a los usuarios del cambio de
> permisos. Es normal.

---

### Resumen rápido de qué archivo va dónde

| Cosa | Dónde está | Dónde va |
|---|---|---|
| Paquete | `notesnap.zip` | Developer Dashboard → Nuevo elemento |
| Textos ficha ES/EN | `store_assets/ficha_store.md` | Store listing |
| Capturas 1280×800 | `store_assets/mockup*.html` → PNG | Store listing → Screenshots |
| Política privacidad | `PRIVACY.md` | GitHub Pages → URL en pestaña Privacy |
| Versión con cobro | `_pro_version_backup/` | Para la futura v1.1 |
