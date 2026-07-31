/**
 * NoteSnap – lógica del popup.
 * Estado local mínimo: la pestaña activa, su clave de almacenamiento y el
 * registro de capturas. Todo se persiste en chrome.storage.local.
 */

const extpay = ExtPay(EXTPAY_ID);

const $ = (id) => document.getElementById(id);
const els = {
  proBadge: $('proBadge'), upgradeBtn: $('upgradeBtn'), pageTitle: $('pageTitle'),
  count: $('count'), captureBtn: $('captureBtn'), gifBtn: $('gifBtn'),
  status: $('status'), list: $('list'), empty: $('empty'),
  exportMd: $('exportMd'), exportPdf: $('exportPdf'), clearAll: $('clearAll'),
  proCta: $('proCta'), proCtaBtn: $('proCtaBtn'),
  viewer: $('viewer'), viewerImg: $('viewerImg'),
};

const state = { tab: null, key: null, record: null, isPro: false };

/* ---------------- Utilidades UI ---------------- */

let statusTimer;
function setStatus(message, kind = 'ok', sticky = false) {
  clearTimeout(statusTimer);
  els.status.textContent = message;
  els.status.className = `status ${kind}`;
  if (!sticky) statusTimer = setTimeout(() => els.status.classList.add('hidden'), 3500);
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function send(msg) {
  return new Promise((resolve) => chrome.runtime.sendMessage(msg, resolve));
}

const debounce = (fn, ms) => {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
};

function slugify(text) {
  return (text || 'video')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // quita tildes/diacríticos
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'video';
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  await chrome.downloads.download({ url, filename: `NoteSnap/${filename}` });
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/* ---------------- Render ---------------- */

function render() {
  const items = state.record?.items || [];
  els.count.textContent = items.length
    ? `${items.length} captura${items.length === 1 ? '' : 's'}`
    : '';
  els.empty.classList.toggle('hidden', items.length > 0);
  els.list.replaceChildren(...items.map(renderItem));
  const exportable = items.length > 0;
  els.exportMd.disabled = !exportable;
  els.exportPdf.disabled = !exportable;
  els.clearAll.disabled = !exportable;
}

function renderItem(item) {
  const li = document.createElement('li');
  li.className = 'item';

  const thumbWrap = document.createElement('div');
  thumbWrap.className = 'thumb-wrap';
  const img = document.createElement('img');
  img.className = 'thumb';
  img.src = item.img;
  img.alt = `Captura en ${formatTime(item.time)}`;
  thumbWrap.appendChild(img);
  if (item.type === 'gif') {
    const tag = document.createElement('span');
    tag.className = 'gif-tag';
    tag.textContent = 'GIF';
    thumbWrap.appendChild(tag);
  }
  thumbWrap.addEventListener('click', () => {
    els.viewerImg.src = item.img;
    els.viewer.classList.remove('hidden');
  });

  const body = document.createElement('div');
  body.className = 'item-body';

  const top = document.createElement('div');
  top.className = 'item-top';
  const ts = document.createElement('button');
  ts.className = 'ts';
  ts.textContent = `⏱ ${formatTime(item.time)}`;
  ts.title = 'Saltar el vídeo a este instante';
  ts.addEventListener('click', () => send({ type: 'SEEK', time: item.time }));
  const del = document.createElement('button');
  del.className = 'del';
  del.textContent = '✕';
  del.title = 'Eliminar captura';
  del.addEventListener('click', async () => {
    state.record.items = state.record.items.filter((i) => i.id !== item.id);
    await savePage(state.key, state.record);
    render();
  });
  top.append(ts, del);

  const note = document.createElement('textarea');
  note.className = 'note';
  note.placeholder = 'Escribe tu nota…';
  note.value = item.note || '';
  note.addEventListener('input', debounce(async () => {
    item.note = note.value;
    await savePage(state.key, state.record);
  }, 400));

  body.append(top, note);
  li.append(thumbWrap, body);
  return li;
}

/* ---------------- Acciones ---------------- */

async function refresh() {
  state.record = await loadPage(state.key);
  render();
}

async function onCapture() {
  els.captureBtn.disabled = true;
  els.captureBtn.textContent = '📸 Capturando…';
  try {
    const res = await send({ type: 'CAPTURE', silent: true });
    if (res?.ok) {
      setStatus(`Captura guardada en ${formatTime(res.item.time)} ✔`, 'ok');
      await refresh();
    } else {
      setStatus(res?.message || 'No se pudo capturar.', res?.reason === 'novideo' ? 'warn' : 'error');
    }
  } finally {
    els.captureBtn.disabled = false;
    els.captureBtn.textContent = '📸 Capturar fotograma';
  }
}

/* GIF Pro: ~3 s a 2 fps (límite de Chrome para captureVisibleTab). */
const GIF_FRAMES = 7;
const GIF_INTERVAL_MS = 550;
const GIF_MAX_WIDTH = 480;

async function onGif() {
  if (!state.isPro) return extpay.openPaymentPage();
  els.gifBtn.disabled = true;
  els.captureBtn.disabled = true;
  try {
    const frames = [];
    for (let i = 0; i < GIF_FRAMES; i++) {
      els.gifBtn.textContent = `🔴 Grabando… ${i + 1}/${GIF_FRAMES}`;
      const res = await send({ type: 'CAPTURE_RAW', maxWidth: GIF_MAX_WIDTH });
      if (!res?.ok) {
        setStatus(res?.message || 'No se pudo grabar el GIF.', 'error');
        return;
      }
      frames.push(res);
      if (i < GIF_FRAMES - 1) await sleep(GIF_INTERVAL_MS);
    }
    els.gifBtn.textContent = '⚙️ Codificando…';
    const dataUrl = await encodeGif(frames);
    const item = {
      id: newId(), type: 'gif', img: dataUrl,
      time: frames[0].time, duration: frames[0].duration,
      note: '', createdAt: Date.now(),
    };
    try {
      state.record = await appendCapture(state.tab.url, frames[0].title || state.tab.title, item);
    } catch (e) {
      setStatus(/quota/i.test(String(e))
        ? 'Almacenamiento lleno: exporta y borra capturas antiguas.'
        : 'No se pudo guardar el GIF.', 'error');
      return;
    }
    setStatus('GIF de 3 s guardado ✔', 'ok');
    render();
  } finally {
    els.gifBtn.disabled = false;
    els.captureBtn.disabled = false;
    els.gifBtn.innerHTML = '🎞️ GIF 3s <span class="lock" data-lock>🔒</span>';
    applyProUi();
  }
}

/** Codifica los frames (dataURLs JPEG) en un GIF con gif.js. */
async function encodeGif(frames) {
  const images = await Promise.all(frames.map((f) => loadImage(f.img)));
  const w = images[0].naturalWidth;
  const h = images[0].naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const gif = new GIF({
    workers: 2,
    quality: 12,
    width: w,
    height: h,
    workerScript: chrome.runtime.getURL('lib/gif.worker.js'),
  });
  for (const img of images) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    gif.addFrame(ctx, { copy: true, delay: GIF_INTERVAL_MS });
  }
  const blob = await new Promise((resolve, reject) => {
    gif.on('finished', resolve);
    gif.on('abort', () => reject(new Error('GIF cancelado')));
    gif.render();
  });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/* ---------------- Exportación ---------------- */

function buildMarkdown() {
  const { record } = state;
  const date = new Date().toLocaleString('es-ES');
  const lines = [
    `# 📝 NoteSnap — ${record.title || 'Notas de vídeo'}`,
    '',
    `- **Página:** <${record.url}>`,
    `- **Exportado:** ${date}`,
    `- **Capturas:** ${record.items.length}`,
    '',
    '---',
    '',
  ];
  for (const item of record.items) {
    const t = formatTime(item.time);
    const link = timestampUrl(record.url, item.time);
    lines.push(`## ⏱ [${t}](${link})${item.type === 'gif' ? ' · GIF' : ''}`, '');
    lines.push(`![Captura en ${t}](${item.img})`, '');
    if (item.note?.trim()) {
      lines.push(...item.note.trim().split('\n').map((l) => `> ${l}`), '');
    }
    lines.push('---', '');
  }
  lines.push('_Generado con NoteSnap 📸_', '');
  return lines.join('\n');
}

async function onExportMd() {
  const md = buildMarkdown();
  const name = `${slugify(state.record.title)}-${new Date().toISOString().slice(0, 10)}.md`;
  await downloadBlob(new Blob([md], { type: 'text/markdown' }), name);
  setStatus('Markdown descargado ✔', 'ok');
}

/**
 * Construye el PDF (diseño editorial) sobre un documento jsPDF dado.
 * Aislado de la UI para poder generarlo también en pruebas fuera del navegador.
 * `jsPDFCtor` = constructor jsPDF; `registerFonts` = registerNoteSnapFonts.
 */
async function buildPdf(record, jsPDFCtor, registerFonts, imageLoader = loadImage) {
  // Paleta (coincide con el popup)
  const C = {
    indigo: [79, 70, 229], violet: [124, 58, 237], soft: [238, 242, 255],
    text: [15, 23, 42], muted: [100, 116, 139], bg: [248, 250, 252], border: [226, 232, 240],
  };
  const doc = new jsPDFCtor({ unit: 'mm', format: 'a4', compress: true });
  registerFonts(doc);
  doc.setFont('Roboto', 'normal');

  const pageW = doc.internal.pageSize.getWidth();   // 210
  const pageH = doc.internal.pageSize.getHeight();  // 297
  const margin = 16;
  const contentW = pageW - margin * 2;
  const footerY = pageH - 12;
  let y = 0;

  const setFill = (c) => doc.setFillColor(c[0], c[1], c[2]);
  const setText = (c) => doc.setTextColor(c[0], c[1], c[2]);
  const setDraw = (c) => doc.setDrawColor(c[0], c[1], c[2]);

  // --- Banda de cabecera con logo (solo página 1) ---
  setFill(C.indigo);
  doc.rect(0, 0, pageW, 34, 'F');
  setFill(C.violet);
  doc.rect(pageW - 46, 0, 46, 34, 'F'); // acento a la derecha
  // Logo: cuadro blanco + triángulo play indigo
  setFill([255, 255, 255]);
  doc.roundedRect(margin, 11, 12, 12, 2.5, 2.5, 'F');
  setFill(C.indigo);
  doc.triangle(margin + 4.2, 14.5, margin + 4.2, 19.5, margin + 8.8, 17, 'F');
  // Wordmark
  setText([255, 255, 255]);
  doc.setFont('Roboto', 'bold').setFontSize(19);
  doc.text('NoteSnap', margin + 16, 18);
  doc.setFont('Roboto', 'normal').setFontSize(9);
  doc.setTextColor(224, 226, 255);
  doc.text('Notas y capturas de vídeo', margin + 16, 24.5);

  // --- Bloque de título del documento ---
  y = 46;
  setText(C.text);
  doc.setFont('Roboto', 'bold').setFontSize(17);
  const titleLines = doc.splitTextToSize(record.title || 'Notas de vídeo', contentW);
  doc.text(titleLines, margin, y);
  y += titleLines.length * 7 + 1;

  // Meta: URL (enlazada) + fecha · nº capturas
  doc.setFont('Roboto', 'normal').setFontSize(9.5);
  setText(C.muted);
  const urlLines = doc.splitTextToSize(record.url || '', contentW);
  doc.textWithLink(urlLines[0], margin, y, { url: record.url });
  y += 5;
  const meta = `${new Date().toLocaleString('es-ES')}  ·  ${record.items.length} captura${record.items.length === 1 ? '' : 's'}`;
  doc.text(meta, margin, y);
  y += 5;
  setDraw(C.border);
  doc.setLineWidth(0.4);
  doc.line(margin, y, pageW - margin, y);
  y += 9;

  const newPage = () => {
    doc.addPage();
    y = margin + 4;
  };
  const ensureSpace = (needed) => {
    if (y + needed > footerY - 4) newPage();
  };

  // --- Capturas ---
  for (const item of record.items) {
    const img = await imageLoader(item.img);
    let imgData = item.img;
    let fmt = item.img.includes('image/png') ? 'PNG' : 'JPEG';
    // jsPDF no acepta GIF animado: se rasteriza el primer frame a JPEG.
    if (item.type === 'gif' && typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      imgData = c.toDataURL('image/jpeg', 0.85);
      fmt = 'JPEG';
    }
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const ratio = ih / iw;
    const imgW = Math.min(contentW, 150);
    const imgH = imgW * ratio;

    doc.setFont('Roboto', 'normal').setFontSize(10.5);
    const noteLines = item.note?.trim() ? doc.splitTextToSize(item.note.trim(), contentW - 8) : [];
    const noteBlockH = noteLines.length ? noteLines.length * 5.2 + 7 : 0;
    ensureSpace(9 + imgH + 3 + noteBlockH + 10);

    // Chip de timestamp (con enlace al minuto del vídeo)
    const label = `${formatTime(item.time)}${item.type === 'gif' ? '  ·  GIF' : ''}`;
    doc.setFont('Roboto', 'bold').setFontSize(10);
    const chipW = doc.getTextWidth(label) + 8;
    setFill(C.soft);
    doc.roundedRect(margin, y, chipW, 7, 3.5, 3.5, 'F');
    setText(C.indigo);
    doc.text(label, margin + 4, y + 4.8);
    doc.link(margin, y, chipW, 7, { url: timestampUrl(record.url, item.time) });
    y += 11;

    // Imagen con marco sutil
    setDraw(C.border);
    doc.setLineWidth(0.3);
    doc.addImage(imgData, fmt, margin, y, imgW, imgH, undefined, 'FAST');
    doc.roundedRect(margin, y, imgW, imgH, 1.5, 1.5, 'S');
    y += imgH + 3;

    // Nota con barra de acento
    if (noteLines.length) {
      const blockH = noteLines.length * 5.2 + 5;
      setFill(C.bg);
      doc.roundedRect(margin, y, contentW, blockH, 2, 2, 'F');
      setFill(C.indigo);
      doc.rect(margin, y, 1.4, blockH, 'F');
      setText([51, 65, 85]);
      doc.setFont('Roboto', 'normal').setFontSize(10.5);
      doc.text(noteLines, margin + 6, y + 5.5);
      y += blockH + 4;
    } else {
      y += 2;
    }
    y += 6;
  }

  // --- Pie de página con numeración (se estampa al final) ---
  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    setDraw(C.border);
    doc.setLineWidth(0.3);
    doc.line(margin, footerY - 3, pageW - margin, footerY - 3);
    doc.setFont('Roboto', 'normal').setFontSize(8);
    setText(C.muted);
    doc.text('Generado con NoteSnap', margin, footerY + 1);
    doc.text(`${p} / ${total}`, pageW - margin, footerY + 1, { align: 'right' });
  }
  return doc;
}

async function onExportPdf() {
  if (!state.isPro) return extpay.openPaymentPage();
  els.exportPdf.disabled = true;
  setStatus('Generando PDF…', 'ok', true);
  try {
    const { jsPDF } = window.jspdf;
    const doc = await buildPdf(state.record, jsPDF, registerNoteSnapFonts);
    const name = `${slugify(state.record.title)}-${new Date().toISOString().slice(0, 10)}.pdf`;
    await downloadBlob(doc.output('blob'), name);
    setStatus('PDF descargado ✔', 'ok');
  } catch (e) {
    setStatus(`Error generando el PDF: ${e.message || e}`, 'error');
  } finally {
    els.exportPdf.disabled = false;
  }
}

async function onClearAll() {
  if (!confirm('¿Borrar TODAS las capturas de esta página?')) return;
  await chrome.storage.local.remove(state.key);
  state.record = null;
  render();
  setStatus('Capturas borradas.', 'ok');
}

/* ---------------- Pro / ExtPay ---------------- */

function applyProUi() {
  document.querySelectorAll('[data-lock]').forEach((el) => {
    el.style.display = state.isPro ? 'none' : '';
  });
  els.proBadge.classList.toggle('hidden', !state.isPro);
  els.upgradeBtn.classList.toggle('hidden', state.isPro);
  els.proCta.classList.toggle('hidden', state.isPro || !(state.record?.items?.length >= 2));
}

async function initPro() {
  try {
    const user = await extpay.getUser();
    state.isPro = !!user.paid;
    chrome.storage.local.set({ ns_pro_cached: state.isPro });
  } catch {
    const { ns_pro_cached } = await chrome.storage.local.get('ns_pro_cached');
    state.isPro = ns_pro_cached === true;
  }
  applyProUi();
}

/* ---------------- Arranque ---------------- */

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  state.tab = tab;

  if (!tab?.url || /^(chrome|edge|about|chrome-extension):/.test(tab.url)) {
    els.pageTitle.textContent = 'Esta página no admite capturas';
    els.captureBtn.disabled = true;
    els.gifBtn.disabled = true;
    render();
    initPro();
    return;
  }

  state.key = pageKey(tab.url);
  els.pageTitle.textContent = tab.title || tab.url;
  els.pageTitle.title = tab.url;

  await refresh();
  await initPro();

  // Si el usuario paga con el popup abierto, desbloquea al instante.
  extpay.onPaid.addListener(() => {
    state.isPro = true;
    chrome.storage.local.set({ ns_pro_cached: true });
    applyProUi();
    setStatus('¡Gracias! NoteSnap Pro desbloqueado ✨', 'ok');
  });

  // Refresca la lista si el SW guarda una captura mientras el popup está abierto.
  // Se ignora mientras se edita una nota: el autosave de la nota también dispara
  // este evento y re-renderizar aquí haría perder el foco del textarea.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[state.key]) return;
    if (document.activeElement?.classList.contains('note')) return;
    state.record = changes[state.key].newValue || null;
    render();
    applyProUi();
  });
}

els.captureBtn.addEventListener('click', onCapture);
els.gifBtn.addEventListener('click', onGif);
els.exportMd.addEventListener('click', onExportMd);
els.exportPdf.addEventListener('click', onExportPdf);
els.clearAll.addEventListener('click', onClearAll);
els.upgradeBtn.addEventListener('click', () => extpay.openPaymentPage());
els.proCtaBtn.addEventListener('click', () => extpay.openPaymentPage());
els.viewer.addEventListener('click', () => els.viewer.classList.add('hidden'));

init();
