// Puntos nuevos propuestos por la comunidad: se guardan solo en este dispositivo.
// La distancia mínima entre POI y el máximo de puntos los define quien usa la herramienta.
import { distanciaM } from './reglas.js';

export const MIN_M_DEFECTO = 20;
export const PROP_TIPOS = ['gimnasio', 'pokeparada', 'nodo'];
const LETRA = { gimnasio: 'G', pokeparada: 'P', nodo: 'N' };
const CLAVE = 'ppcell_propuesta';

const vacia = () => ({ nombre: '', minM: MIN_M_DEFECTO, max: 0, puntos: [] });

export function cargar() {
  try {
    const c = JSON.parse(localStorage.getItem(CLAVE));
    if (c && Array.isArray(c.puntos)) return {
      nombre: c.nombre || '',
      minM: c.minM > 0 ? c.minM : MIN_M_DEFECTO,
      max: c.max > 0 ? c.max : 0,
      puntos: c.puntos.filter(p => PROP_TIPOS.includes(p.tipo)),
    };
  } catch { /* datos dañados: se empieza de cero */ }
  return vacia();
}
export const guardar = c => localStorage.setItem(CLAVE, JSON.stringify(c));
export const nueva = c => ({ ...vacia(), minM: c.minM, max: c.max });
export const nuevoId = () => Math.random().toString(36).slice(2, 10);

/** Etiqueta corta por tipo y orden de creación: G1, G2, P1, N1… */
export function etiquetas(puntos) {
  const n = { gimnasio: 0, pokeparada: 0, nodo: 0 };
  return new Map(puntos.map(p => [p.id, `${LETRA[p.tipo]}${++n[p.tipo]}`]));
}

/** POI más cercano a un punto, entre los existentes y los demás puntos de la propuesta. */
export function masCercano(p, pois, puntos) {
  let mejor = null;
  const ver = (q, existente) => {
    if (Math.abs(q.lat - p.lat) > 0.005 || Math.abs(q.lng - p.lng) > 0.008) return;
    const d = distanciaM(p, q);
    if (!mejor || d < mejor.d) mejor = { d, q, existente };
  };
  for (const q of pois) if (q.tipo !== 'ruta') ver(q, true);
  for (const q of puntos) if (q.id !== p.id) ver(q, false);
  return mejor;
}

/** Resumen: cuentas por tipo, puntos más cerca que la distancia mínima y aviso si se pasa del máximo. */
export function analizar(c, pois) {
  const cerca = new Map(c.puntos.map(p => [p.id, masCercano(p, pois, c.puntos)]));
  const conflictos = c.puntos.filter(p => (cerca.get(p.id)?.d ?? Infinity) < c.minM);
  const cuenta = { gimnasio: 0, pokeparada: 0, nodo: 0 };
  for (const p of c.puntos) cuenta[p.tipo]++;
  const total = c.puntos.length;
  const avisos = [];
  if (c.max && total > c.max) avisos.push(`Hay ${total} puntos y el máximo que fijaste es ${c.max}. Quita ${total - c.max}.`);
  return { cerca, conflictos, cuenta, total, avisos };
}

const escCsv = v => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = filas => '\uFEFF' + filas.map(r => r.map(escCsv).join(',')).join('\r\n') + '\r\n';
const coord = v => v.toFixed(7);

/** CSV en tres bloques lado a lado (gimnasios, pokeparadas, nodos) con latitud y longitud. */
export function csvBloques(c) {
  const por = { gimnasio: [], pokeparada: [], nodo: [] };
  for (const p of c.puntos) por[p.tipo].push(p);
  const celdas = (lista, i) => lista[i] ? [i + 1, coord(lista[i].lat), coord(lista[i].lng)] : ['', '', ''];
  const filas = [
    [`Comunidad: ${c.nombre || ''}`],
    [],
    ['Gimnasio #', 'Latitud', 'Longitud', '', 'Pokeparada #', 'Latitud', 'Longitud', '', 'Nodo #', 'Latitud', 'Longitud'],
  ];
  const n = Math.max(por.gimnasio.length, por.pokeparada.length, por.nodo.length);
  for (let i = 0; i < n; i++) filas.push([...celdas(por.gimnasio, i), '', ...celdas(por.pokeparada, i), '', ...celdas(por.nodo, i)]);
  return csv(filas);
}

const TIPO_TXT = { gimnasio: 'Gimnasio', pokeparada: 'Pokeparada', nodo: 'Nodo energético' };

/** CSV de una fila por punto, que se importa como capa en Google My Maps. */
export function csvLista(filas) {
  return csv([['Nombre', 'Tipo', 'Latitud', 'Longitud'], ...filas.map(f => [f.nombre, TIPO_TXT[f.tipo] || f.tipo, coord(f.lat), coord(f.lng)])]);
}

/** POIs existentes a menos de `radio` metros de algún punto de la propuesta. */
export function existentesCercanos(c, pois, radio = 300) {
  const g = radio / 111000;
  return pois.filter(q => q.tipo !== 'ruta' && c.puntos.some(p =>
    Math.abs(q.lat - p.lat) < g && Math.abs(q.lng - p.lng) < g * 1.6 && distanciaM(p, q) <= radio));
}

export function fmtDist(m) { return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2).replace('.', ',')} km`; }
