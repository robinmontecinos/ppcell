// Datos: caché local en IndexedDB + sincronización incremental con Supabase (solo baja lo que cambió).
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const DB = 'ppcell', VERSION = 1;
const TABLAS = {
  pois:              { campos: 'id,tipo,lat,lng,nombre,imagen,updated_at,deleted_at', clave: 'id' },
  planificados:      { campos: 'id,lat,lng,nombre,estado,notas,updated_at,deleted_at', clave: 'id' },
  celdas_escaneadas: { campos: 'celda,nivel,escaneada,updated_at', clave: 'celda' },
};
const SOLAPE_MS = 5 * 60 * 1000;   // vuelve a pedir 5 min hacia atrás por transacciones que confirmaron tarde
const PAGINA = 1000;

let dbPromesa;
function abrir() {
  return dbPromesa ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const [t, { clave }] of Object.entries(TABLAS)) if (!db.objectStoreNames.contains(t)) db.createObjectStore(t, { keyPath: clave });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const tx = async (stores, modo = 'readonly') => (await abrir()).transaction(stores, modo);
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const fin = t => new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });

export async function todos(tabla) { return req((await tx([tabla])).objectStore(tabla).getAll()); }
async function meta(k) { return req((await tx(['meta'])).objectStore('meta').get(k)); }
async function fijarMeta(k, v) { const t = await tx(['meta'], 'readwrite'); t.objectStore('meta').put(v, k); await fin(t); }

async function pedir(ruta, opciones = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${ruta}`, {
    ...opciones,
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json', ...(opciones.headers || {}) },
  });
  const texto = await r.text();
  let json = null; try { json = texto ? JSON.parse(texto) : null; } catch {}
  if (!r.ok) throw new Error(json?.message || `HTTP ${r.status}`);
  return json;
}

/** Sincroniza una tabla. Devuelve cuántas filas cambiaron localmente. */
async function sincronizarTabla(tabla) {
  const { campos, clave } = TABLAS[tabla];
  const desde = (await meta(`max_${tabla}`)) || '1970-01-01T00:00:00Z';
  const corte = new Date(new Date(desde).getTime() - SOLAPE_MS).toISOString();
  let max = desde, cambios = 0, offset = 0;
  for (;;) {
    const filas = await pedir(`${tabla}?select=${campos}&updated_at=gt.${encodeURIComponent(corte)}&order=updated_at.asc,${clave}.asc&limit=${PAGINA}&offset=${offset}`);
    if (!filas?.length) break;
    const t = await tx([tabla], 'readwrite'); const os = t.objectStore(tabla);
    for (const f of filas) {
      if (f.deleted_at) os.delete(f[clave]); else os.put(f);
      if (f.updated_at > max) max = f.updated_at;
      cambios++;
    }
    await fin(t);
    if (filas.length < PAGINA) break;
    offset += PAGINA;
  }
  await fijarMeta(`max_${tabla}`, max);
  return cambios;
}

/** Sincroniza todo. Devuelve { pois, planificados, celdas_escaneadas } con el número de filas recibidas. */
export async function sincronizar() {
  const out = {};
  for (const t of Object.keys(TABLAS)) out[t] = await sincronizarTabla(t);
  await fijarMeta('ultima_sync', new Date().toISOString());
  return out;
}
export const ultimaSync = () => meta('ultima_sync');

/** Borra la caché local (la próxima sincronización baja todo de nuevo). */
export async function reiniciarCache() {
  const nombres = [...Object.keys(TABLAS), 'meta'];
  const t = await tx(nombres, 'readwrite');
  for (const n of nombres) t.objectStore(n).clear();
  await fin(t);
}

// ---------- Edición (requiere clave personal) ----------
export async function verificarClave(clave) {
  await pedir('rpc/importar_pois', { method: 'POST', body: JSON.stringify({ p_clave: clave, p_pois: [], p_celdas: [] }) });
  return true;
}
export async function guardarPlanificado(clave, p, borrar = false) {
  return pedir('rpc/guardar_planificado', {
    method: 'POST',
    body: JSON.stringify({ p_clave: clave, p_id: p.id || null, p_lat: p.lat, p_lng: p.lng, p_nombre: p.nombre, p_estado: p.estado || 'idea', p_notas: p.notas || null, p_borrar: borrar }),
  });
}
