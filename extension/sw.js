import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

// Estado persistente (chrome.storage.local):
//   clave        → clave personal de la extensión
//   pausado      → bool
//   pendientes   → { pois: {id: poi}, celdas: {celda: nivel} }
//   firmas       → { id: "tipo|lat|lng|nombre|imagen" } de lo ya subido (para no reenviar lo que no cambió)
//   celdasSubidas→ { celda: epochMs } (reenvía una celda como máximo cada 6 h)
//   stats        → { capturados, subidos, nuevos, cambiados, ultimoEnvio, ultimoError }

const LOTE = 1000;
const REENVIO_CELDA_MS = 6 * 3600 * 1000;

// Serializa accesos a storage dentro de la vida del service worker (evita escrituras perdidas).
let cola = Promise.resolve();
const enSerie = fn => (cola = cola.then(fn, fn));

const firma = p => [p.tipo, p.lat.toFixed(6), p.lng.toFixed(6), p.nombre || '', p.imagen || ''].join('|');

async function leer(...claves) { return chrome.storage.local.get(claves); }

async function actualizarBadge() {
  const { pendientes } = await leer('pendientes');
  const n = pendientes ? Object.keys(pendientes.pois).length : 0;
  await chrome.action.setBadgeBackgroundColor({ color: '#2f6b3a' });
  await chrome.action.setBadgeText({ text: n ? (n > 999 ? '999+' : String(n)) : '' });
}

async function registrarCaptura(pois, celdas, l16SinParadas, muestra) {
  const { pendientes = { pois: {}, celdas: {} }, firmas = {}, celdasSubidas = {}, stats = {}, pausado } =
    await leer('pendientes', 'firmas', 'celdasSubidas', 'stats', 'pausado');
  if (pausado) return;
  let agregados = 0;
  for (const p of pois || []) {
    if (!p?.id || typeof p.lat !== 'number') continue;
    const prev = pendientes.pois[p.id];
    // Conserva nombre/imagen si una respuesta posterior viene sin ellos.
    const fusion = { ...p, nombre: p.nombre ?? prev?.nombre ?? null, imagen: p.imagen ?? prev?.imagen ?? null };
    const fSubida = firmas[p.id];
    if (fSubida) {
      const [, , , nom, img] = fSubida.split('|');
      if (!fusion.nombre && nom) fusion.nombre = nom;
      if (!fusion.imagen && img) fusion.imagen = img;
      if (firma(fusion) === fSubida) continue;   // ya subido y sin cambios
    }
    pendientes.pois[p.id] = fusion; agregados++;
  }
  const ahora = Date.now();
  for (const c of celdas || []) {
    if (!c?.celda) continue;
    if (celdasSubidas[c.celda] && ahora - celdasSubidas[c.celda] < REENVIO_CELDA_MS) continue;
    pendientes.celdas[c.celda] = c.nivel;
  }
  stats.capturados = (stats.capturados || 0) + (pois?.length || 0);
  // Para avisar en el popup si el filtro PokéStops del mapa oficial está apagado.
  if (celdas?.length) stats.ultimaConParadas = ahora;
  if (l16SinParadas) stats.ultimaSinParadas = ahora;
  if (muestra) stats.ultimaMuestra = ahora;
  await chrome.storage.local.set({ pendientes, stats });
  await actualizarBadge();
  if (Object.keys(pendientes.pois).length >= 300) await subir();
  return agregados;
}

async function llamarRpc(nombre, cuerpo) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${nombre}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  });
  const texto = await r.text();
  let json = null; try { json = JSON.parse(texto); } catch {}
  if (!r.ok) throw new Error(json?.message || `HTTP ${r.status}`);
  return json;
}

async function subir() {
  const { clave, pendientes, firmas = {}, celdasSubidas = {}, stats = {} } =
    await leer('clave', 'pendientes', 'firmas', 'celdasSubidas', 'stats');
  if (!pendientes) return { ok: true, nada: true };
  const ids = Object.keys(pendientes.pois);
  const celdas = Object.keys(pendientes.celdas);
  if (!ids.length && !celdas.length) return { ok: true, nada: true };
  if (!clave) { stats.ultimoError = 'Falta la clave personal (ábrela en el popup)'; await chrome.storage.local.set({ stats }); return { ok: false, error: stats.ultimoError }; }

  try {
    for (let i = 0; i < Math.max(ids.length, celdas.length); i += LOTE) {
      const lotePois = ids.slice(i, i + LOTE).map(id => pendientes.pois[id]);
      const loteCeldas = celdas.slice(i, i + LOTE).map(c => ({ celda: c, nivel: pendientes.celdas[c] }));
      const res = await llamarRpc('importar_pois', { p_clave: clave, p_pois: lotePois, p_celdas: loteCeldas });
      const ahora = Date.now();
      for (const p of lotePois) { firmas[p.id] = firma(p); delete pendientes.pois[p.id]; }
      for (const c of loteCeldas) { celdasSubidas[c.celda] = ahora; delete pendientes.celdas[c.celda]; }
      stats.subidos = (stats.subidos || 0) + lotePois.length;
      stats.nuevos = (stats.nuevos || 0) + (res?.nuevos || 0);
      stats.cambiados = (stats.cambiados || 0) + (res?.cambiados || 0);
      stats.ultimoEnvio = ahora;
      stats.ultimoError = null;
      await chrome.storage.local.set({ pendientes, firmas, celdasSubidas, stats });
    }
    await actualizarBadge();
    return { ok: true };
  } catch (e) {
    stats.ultimoError = String(e.message || e);
    await chrome.storage.local.set({ stats });
    return { ok: false, error: stats.ultimoError };
  }
}

async function verificarClave(clave) {
  try {
    await llamarRpc('importar_pois', { p_clave: clave, p_pois: [], p_celdas: [] });
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.alarms.create('subir', { periodInMinutes: 0.5 });
  await actualizarBadge();
});
chrome.runtime.onStartup.addListener(async () => {
  if (!(await chrome.alarms.get('subir'))) await chrome.alarms.create('subir', { periodInMinutes: 0.5 });
});
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'subir') enSerie(subir); });

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      if (msg?.tipo === 'captura') sendResponse({ ok: true, agregados: await enSerie(() => registrarCaptura(msg.pois, msg.celdas, msg.l16SinParadas, msg.muestra)) });
      else if (msg?.tipo === 'diag') {
        await enSerie(async () => { const { diag = [] } = await leer('diag'); diag.push(msg.d); await chrome.storage.local.set({ diag: diag.slice(-60) }); });
        sendResponse({ ok: true });
      }
      else if (msg?.tipo === 'subirAhora') sendResponse(await enSerie(subir));
      else if (msg?.tipo === 'verificarClave') sendResponse(await verificarClave(msg.clave));
      else if (msg?.tipo === 'olvidarSubidos') { await enSerie(() => chrome.storage.local.set({ firmas: {}, celdasSubidas: {} })); sendResponse({ ok: true }); }
      else sendResponse({ ok: false, error: 'mensaje desconocido' });
    } catch (e) { sendResponse({ ok: false, error: String(e?.message || e) }); }
  })();
  return true;
});
