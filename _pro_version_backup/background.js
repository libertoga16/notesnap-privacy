/**
 * NoteSnap – service worker (Manifest V3).
 *
 * Flujo de captura:
 *  1. Se inyecta un probe en la pestaña activa (activeTab + scripting) que
 *     localiza el <video> visible más grande y devuelve su rect y currentTime.
 *  2. chrome.tabs.captureVisibleTab hace un screenshot del viewport.
 *     (NO se usa canvas.drawImage sobre el <video>: en vídeos cross-origin
 *     como YouTube el canvas queda "tainted" y toDataURL falla.)
 *  3. Se recorta al rect del vídeo con OffscreenCanvas, corrigiendo por
 *     devicePixelRatio, y se comprime a JPEG.
 *  4. Si el recorte sale negro (DRM tipo Netflix), se avisa y no se guarda.
 */

importScripts('lib/ExtPay.js', 'common.js');

const extpay = ExtPay(EXTPAY_ID);
extpay.startBackground();

const MAX_CAPTURE_WIDTH = 1280; // px; mantiene el JPEG en un tamaño razonable
const JPEG_QUALITY = 0.85;

/* ------------------------------------------------------------------ */
/* Funciones que se INYECTAN en la página (deben ser autocontenidas). */
/* ------------------------------------------------------------------ */

/** Localiza el <video> visible más grande del frame y mide su rect en viewport. */
function probeVideo() {
  const candidates = [...document.querySelectorAll('video')]
    .map((v) => {
      const r = v.getBoundingClientRect();
      const x = Math.max(r.left, 0);
      const y = Math.max(r.top, 0);
      const w = Math.min(r.right, innerWidth) - x;
      const h = Math.min(r.bottom, innerHeight) - y;
      return { v, x, y, w, h, area: Math.max(w, 0) * Math.max(h, 0) };
    })
    .filter((c) => c.area > 10000 && c.v.readyState >= 1);
  if (!candidates.length) return null;
  const best = candidates.sort((a, b) => b.area - a.area)[0];
  return {
    rect: { x: best.x, y: best.y, w: best.w, h: best.h },
    time: best.v.currentTime,
    duration: best.v.duration,
    dpr: devicePixelRatio,
    vw: innerWidth,
    vh: innerHeight,
    title: document.title,
    url: location.href,
    isTop: window === window.top,
  };
}

/** En el frame principal: rect del <iframe> visible más grande (embeds). */
function probeLargestIframe() {
  const frames = [...document.querySelectorAll('iframe')]
    .map((f) => {
      const r = f.getBoundingClientRect();
      const x = Math.max(r.left, 0);
      const y = Math.max(r.top, 0);
      const w = Math.min(r.right, innerWidth) - x;
      const h = Math.min(r.bottom, innerHeight) - y;
      return { x, y, w, h, area: Math.max(w, 0) * Math.max(h, 0) };
    })
    .filter((c) => c.area > 10000);
  if (!frames.length) return null;
  const best = frames.sort((a, b) => b.area - a.area)[0];
  return {
    rect: { x: best.x, y: best.y, w: best.w, h: best.h },
    dpr: devicePixelRatio,
    vw: innerWidth,
    vh: innerHeight,
    title: document.title,
    url: location.href,
  };
}

/** Toast no intrusivo dentro de la página. */
function showToast(message, kind) {
  const prev = document.getElementById('__notesnap_toast');
  if (prev) prev.remove();
  const el = document.createElement('div');
  el.id = '__notesnap_toast';
  el.textContent = message;
  el.style.cssText = [
    'position:fixed', 'top:16px', 'left:50%', 'transform:translateX(-50%)',
    'z-index:2147483647', 'padding:10px 18px', 'border-radius:10px',
    'font:600 14px/1.4 system-ui,sans-serif', 'color:#fff',
    'box-shadow:0 6px 24px rgba(0,0,0,.35)', 'pointer-events:none',
    'transition:opacity .4s', 'max-width:80vw',
    `background:${kind === 'error' ? '#dc2626' : kind === 'warn' ? '#d97706' : '#16a34a'}`,
  ].join(';');
  document.documentElement.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; }, 2600);
  setTimeout(() => el.remove(), 3100);
}

/** Overlay de nota rápida (Pro): input flotante; envía el texto al SW. */
function quickNoteOverlay(captureId) {
  const prev = document.getElementById('__notesnap_note');
  if (prev) prev.remove();
  const wrap = document.createElement('div');
  wrap.id = '__notesnap_note';
  wrap.style.cssText =
    'position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;' +
    'background:#1e1e2e;border-radius:12px;padding:12px;display:flex;gap:8px;' +
    'box-shadow:0 8px 30px rgba(0,0,0,.4);align-items:center;font:14px system-ui,sans-serif';
  const input = document.createElement('input');
  input.placeholder = 'Nota para esta captura… (Enter para guardar, Esc para omitir)';
  input.style.cssText =
    'width:min(420px,70vw);padding:8px 10px;border-radius:8px;border:1px solid #444;' +
    'background:#2a2a3c;color:#fff;outline:none;font:inherit';
  wrap.appendChild(input);
  document.documentElement.appendChild(wrap);
  input.focus();
  const finish = (note) => {
    wrap.remove();
    chrome.runtime.sendMessage({ type: 'QUICKNOTE_RESULT', captureId, note, url: location.href });
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') finish(input.value.trim());
    if (e.key === 'Escape') finish('');
    e.stopPropagation();
  });
}

/** Salta el vídeo de la página a un instante concreto. */
function seekVideo(seconds) {
  const v = [...document.querySelectorAll('video')]
    .sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight))[0];
  if (v && isFinite(seconds)) v.currentTime = seconds;
}

/* ------------------------------------------------------ */
/* Helpers del service worker                              */
/* ------------------------------------------------------ */

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}

function isRestrictedUrl(url = '') {
  return /^(chrome|chrome-extension|edge|about|devtools|view-source):/.test(url) ||
    url.startsWith('https://chrome.google.com/webstore') ||
    url.startsWith('https://chromewebstore.google.com');
}

async function toast(tabId, message, kind = 'ok') {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: showToast,
      args: [message, kind],
    });
  } catch {
    /* página restringida: silencioso */
  }
}

/** ¿Usuario Pro? Consulta ExtPay con caché local como respaldo offline. */
async function isPro() {
  try {
    const user = await extpay.getUser();
    await chrome.storage.local.set({ ns_pro_cached: !!user.paid });
    return !!user.paid;
  } catch {
    const { ns_pro_cached } = await chrome.storage.local.get('ns_pro_cached');
    return ns_pro_cached === true;
  }
}

/** ArrayBuffer -> base64 (btoa por bloques para no reventar la pila). */
function bufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/**
 * Recorta el screenshot del viewport al rect del vídeo y lo codifica en JPEG.
 * Devuelve además si el recorte es (casi) negro -> probable DRM.
 */
async function cropAndEncode(screenshotDataUrl, probe, maxWidth = MAX_CAPTURE_WIDTH) {
  const blob = await (await fetch(screenshotDataUrl)).blob();
  const bmp = await createImageBitmap(blob);
  // El screenshot mide viewport*dpr (o un factor propio en pantallas escaladas):
  const scale = bmp.width / probe.vw;
  const sx = Math.max(0, Math.round(probe.rect.x * scale));
  const sy = Math.max(0, Math.round(probe.rect.y * scale));
  const sw = Math.min(bmp.width - sx, Math.round(probe.rect.w * scale));
  const sh = Math.min(bmp.height - sy, Math.round(probe.rect.h * scale));
  if (sw < 10 || sh < 10) throw new Error('El vídeo no es visible en el viewport');

  const outW = Math.min(sw, maxWidth);
  const outH = Math.round(sh * (outW / sw));
  const canvas = new OffscreenCanvas(outW, outH);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, outW, outH);
  bmp.close();

  // Detección de frame negro (DRM): muestreo de luminancia.
  const { data } = ctx.getImageData(0, 0, outW, outH);
  let sum = 0, sumSq = 0, n = 0;
  const step = Math.max(4, Math.floor(data.length / 4 / 2000)) * 4; // ~2000 muestras
  for (let i = 0; i < data.length; i += step) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    sum += lum; sumSq += lum * lum; n++;
  }
  const mean = sum / n;
  const std = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
  const isBlack = mean < 10 && std < 6;

  const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
  return {
    dataUrl: 'data:image/jpeg;base64,' + bufferToBase64(await jpeg.arrayBuffer()),
    isBlack,
    width: outW,
    height: outH,
  };
}

/**
 * Localiza el vídeo en la pestaña (frame principal o, si no, el iframe de
 * embed más grande) y devuelve el probe con el que recortar.
 */
async function findVideo(tabId) {
  let results;
  try {
    results = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: probeVideo,
    });
  } catch {
    // Con solo activeTab, los iframes de otro origen pueden ser inaccesibles:
    // reintento limitado al frame principal.
    results = await chrome.scripting.executeScript({
      target: { tabId },
      func: probeVideo,
    });
  }
  const probes = results.map((r) => r.result).filter(Boolean);
  const inTop = probes.find((p) => p.isTop);
  if (inTop) return inTop;

  if (probes.length) {
    // El vídeo vive en un iframe (embed). Recortamos al rect del iframe
    // más grande del frame principal: en embeds típicos el vídeo lo llena.
    const sub = probes[0];
    const [{ result: iframeProbe }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: probeLargestIframe,
    });
    if (iframeProbe) {
      return { ...iframeProbe, time: sub.time, duration: sub.duration };
    }
    return null;
  }
  return null;
}

/** Captura sin guardar: base del flujo normal y de los frames del GIF. */
async function captureRaw(tab, maxWidth) {
  if (!tab || isRestrictedUrl(tab.url)) {
    return { ok: false, reason: 'restricted', message: 'NoteSnap no puede capturar en esta página.' };
  }
  const probe = await findVideo(tab.id);
  if (!probe) {
    return { ok: false, reason: 'novideo', message: 'No se ha encontrado ningún vídeo visible en la página.' };
  }
  const screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  const { dataUrl, isBlack, width, height } = await cropAndEncode(screenshot, probe, maxWidth);
  if (isBlack) {
    return {
      ok: false,
      reason: 'black',
      message: 'El fotograma ha salido negro (contenido protegido por DRM). No se ha guardado.',
    };
  }
  return { ok: true, img: dataUrl, width, height, time: probe.time, duration: probe.duration, title: probe.title, url: probe.url };
}

/** Flujo completo: captura, guarda y avisa. Devuelve el item guardado. */
async function captureAndSave(tab, { withQuickNote = false, silent = false } = {}) {
  const raw = await captureRaw(tab);
  if (!raw.ok) {
    if (!silent) await toast(tab.id, raw.message, raw.reason === 'novideo' ? 'warn' : 'error');
    return raw;
  }
  const item = {
    id: newId(),
    type: 'img',
    img: raw.img,
    time: raw.time,
    duration: raw.duration,
    note: '',
    createdAt: Date.now(),
  };
  try {
    await appendCapture(tab.url, raw.title || tab.title, item);
  } catch (e) {
    const full = /quota/i.test(String(e));
    await toast(tab.id, full
      ? 'Almacenamiento lleno: exporta tus notas y borra capturas antiguas.'
      : 'No se pudo guardar la captura.', 'error');
    return { ok: false, reason: 'storage', message: String(e) };
  }
  if (!silent) {
    await toast(tab.id, `📸 Captura guardada en ${formatTime(raw.time)}`, 'ok');
  }
  if (withQuickNote) {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: quickNoteOverlay,
      args: [item.id],
    });
  }
  return { ok: true, item, url: tab.url };
}

/* ------------------------------------------------------ */
/* Atajos de teclado                                       */
/* ------------------------------------------------------ */

chrome.commands.onCommand.addListener(async (command) => {
  const tab = await getActiveTab();
  if (!tab) return;
  if (command === 'capture-frame') {
    await captureAndSave(tab);
  } else if (command === 'capture-with-note') {
    if (await isPro()) {
      await captureAndSave(tab, { withQuickNote: true });
    } else {
      await toast(tab.id, '✨ La captura con nota rápida es una función Pro. Ábrela desde el popup de NoteSnap.', 'warn');
    }
  }
});

/* ------------------------------------------------------ */
/* Mensajería con el popup / overlays                      */
/* ------------------------------------------------------ */

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg.type) {
      case 'CAPTURE': {
        const tab = await getActiveTab();
        sendResponse(await captureAndSave(tab, { silent: !!msg.silent }));
        break;
      }
      case 'CAPTURE_RAW': {
        const tab = await getActiveTab();
        sendResponse(await captureRaw(tab, msg.maxWidth));
        break;
      }
      case 'SEEK': {
        const tab = await getActiveTab();
        try {
          await chrome.scripting.executeScript({
            target: { tabId: tab.id, allFrames: true },
            func: seekVideo,
            args: [msg.time],
          });
          sendResponse({ ok: true });
        } catch (e) {
          sendResponse({ ok: false, message: String(e) });
        }
        break;
      }
      case 'QUICKNOTE_RESULT': {
        // Respuesta del overlay de nota rápida: adjunta la nota a la captura.
        const pageUrl = msg.url || sender.tab?.url;
        if (msg.note && pageUrl) {
          const key = pageKey(pageUrl);
          const record = await loadPage(key);
          const item = record?.items.find((i) => i.id === msg.captureId);
          if (item) {
            item.note = msg.note;
            await savePage(key, record);
          }
        }
        sendResponse({ ok: true });
        break;
      }
      case 'IS_PRO': {
        sendResponse({ paid: await isPro() });
        break;
      }
      default:
        sendResponse({ ok: false, message: 'Mensaje desconocido' });
    }
  })().catch((e) => sendResponse({ ok: false, message: String(e) }));
  return true; // respuesta asíncrona
});
