/**
 * NoteSnap – utilidades compartidas (service worker + popup).
 * Sin dependencias de `window`/`document` para poder cargarse
 * con importScripts() en el service worker.
 */

/** ID de la extensión en extensionpay.com. CÁMBIALO aquí si registras otro id. */
const EXTPAY_ID = 'notesnap';

/** Prefijo de las claves de almacenamiento por página. */
const STORE_PREFIX = 'captures::';

/**
 * Normaliza una URL a una clave estable de página.
 * - YouTube: solo cuenta el id del vídeo (ignora t=, list=, etc.).
 * - Resto: origen + ruta, sin hash ni parámetros de tiempo.
 */
function pageKey(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./, '');
    if (host === 'youtube.com' && u.pathname === '/watch' && u.searchParams.get('v')) {
      return `${STORE_PREFIX}youtube.com/watch?v=${u.searchParams.get('v')}`;
    }
    if (host === 'youtu.be') {
      return `${STORE_PREFIX}youtube.com/watch?v=${u.pathname.slice(1)}`;
    }
    const params = new URLSearchParams(u.search);
    for (const p of ['t', 'start', 'time_continue']) params.delete(p);
    const qs = params.toString();
    return `${STORE_PREFIX}${host}${u.pathname}${qs ? '?' + qs : ''}`;
  } catch {
    return `${STORE_PREFIX}${rawUrl}`;
  }
}

/** Segundos -> "mm:ss" o "h:mm:ss". */
function formatTime(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/**
 * Devuelve una URL que abre el vídeo en ese instante, si la
 * plataforma lo soporta (YouTube y Vimeo); si no, la URL original.
 */
function timestampUrl(rawUrl, seconds) {
  const t = Math.floor(seconds || 0);
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./, '');
    if (host === 'youtube.com' || host === 'youtu.be' || host === 'm.youtube.com') {
      u.searchParams.set('t', `${t}s`);
      return u.toString();
    }
    if (host === 'vimeo.com') {
      u.hash = `t=${t}s`;
      return u.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

/** Lee el registro de capturas de una página. */
async function loadPage(key) {
  const data = await chrome.storage.local.get(key);
  return data[key] || null;
}

/** Guarda el registro de capturas de una página. */
async function savePage(key, record) {
  await chrome.storage.local.set({ [key]: record });
}

/**
 * Añade una captura al registro de su página y la persiste.
 * Lanza el error de cuota tal cual para que el llamante avise al usuario.
 */
async function appendCapture(url, title, item) {
  const key = pageKey(url);
  const record = (await loadPage(key)) || { url, title, createdAt: Date.now(), items: [] };
  record.title = title || record.title;
  record.url = url;
  record.items.push(item);
  await savePage(key, record);
  return record;
}

/** Id corto y único para cada captura. */
function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
