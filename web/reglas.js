// Reglas de Pokémon GO sobre celdas S2 (fuente: documento "Puntos de Interés" de la comunidad).
import { celdaDe, clave } from './s2.js';

// Pokeparadas + gimnasios en una celda L14 → gimnasios que corresponden.
export const UMBRALES_GIM = [2, 6, 20];   // con 2 → 1 gimnasio, con 6 → 2, con 20 → 3
export function gimnasiosEsperados(n) { return UMBRALES_GIM.filter(u => n >= u).length; }
export function siguienteUmbral(n) { return UMBRALES_GIM.find(u => n < u) ?? null; }

export const DISTANCIA_MINIMA_M = 20;     // separación mínima aproximada entre POIs
export const CUENTAN_PARA_GIM = new Set(['pokeparada', 'gimnasio']);   // los nodos no suman
export const PLAN_ACTIVO = new Set(['idea', 'postulado']);            // planificados que aún no existen en el juego

/**
 * Agrega POIs y planificados por celda.
 * Devuelve { l14: Map(clave → resumen), l17: Map(clave → resumen) }.
 */
export function agregar(pois, planificados) {
  const l14 = new Map(), l17 = new Map();
  const base14 = c => ({ celda: c, paradas: 0, gimnasios: 0, nodos: 0, plan: 0, pois: [] });
  const base17 = c => ({ celda: c, paradas: 0, gimnasios: 0, nodos: 0, plan: 0 });
  for (const p of pois) {
    if (p.tipo === 'ruta') continue;
    const c14 = celdaDe(p.lat, p.lng, 14), c17 = celdaDe(p.lat, p.lng, 17);
    const a = l14.get(clave(c14)) ?? l14.set(clave(c14), base14(c14)).get(clave(c14));
    const b = l17.get(clave(c17)) ?? l17.set(clave(c17), base17(c17)).get(clave(c17));
    const campo = p.tipo === 'pokeparada' ? 'paradas' : p.tipo === 'gimnasio' ? 'gimnasios' : 'nodos';
    a[campo]++; b[campo]++; a.pois.push(p);
  }
  for (const p of planificados) {
    if (!PLAN_ACTIVO.has(p.estado)) continue;
    const c14 = celdaDe(p.lat, p.lng, 14), c17 = celdaDe(p.lat, p.lng, 17);
    const a = l14.get(clave(c14)) ?? l14.set(clave(c14), base14(c14)).get(clave(c14));
    const b = l17.get(clave(c17)) ?? l17.set(clave(c17), base17(c17)).get(clave(c17));
    a.plan++; b.plan++;
  }
  return { l14, l17 };
}

/** Texto y números del estado de una celda L14. */
export function estadoL14(r) {
  const n = (r?.paradas || 0) + (r?.gimnasios || 0);
  const esperado = gimnasiosEsperados(n);
  const sig = siguienteUmbral(n);
  return { n, esperado, actuales: r?.gimnasios || 0, faltan: sig == null ? 0 : sig - n, siguiente: sig, conPlan: n + (r?.plan || 0) };
}

/** Distancia en metros (haversine). */
export function distanciaM(a, b) {
  const R = 6371008.8, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
