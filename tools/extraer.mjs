// Extrae POIs (pokeparadas, gimnasios, nodos energéticos) de captura/respuestas.jsonl → captura/pois.json
import { readFileSync, writeFileSync } from 'node:fs';

const lineas = readFileSync(new URL('../captura/respuestas.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean);
const pois = new Map();
const celdasPedidas = new Set();
const TIPOS = { PGO_POKESTOP: 'pokeparada', PGO_GYM: 'gimnasio', PGO_POWERSPOT: 'nodo', PGO_ROUTE: 'ruta' };

function agregar(o, celda) {
  const d = o.pgoPokestop || o.pgoGym || o.pgoPowerspot || o.pgoRoute;
  const loc = d?.location || d?.startLocation || d?.mapObjectLocation;
  if (!loc) return;
  const prev = pois.get(o.id) || {};
  pois.set(o.id, {
    ...prev, id: o.id, tipo: TIPOS[o.mapObjectType] || o.mapObjectType,
    lat: loc.latitude, lng: loc.longitude,
    nombre: d.name ?? prev.nombre ?? null,
    imagen: d.imageUrl ?? prev.imagen ?? null,
    equipo: d.team ?? prev.equipo ?? null,
    score: o.score ?? prev.score ?? null,
    celdaConsulta: celda ?? prev.celdaConsulta ?? null,
  });
}

for (const l of lineas) {
  let r; try { r = JSON.parse(l); } catch { continue; }
  if (!r.body || !/graphql/.test(r.url || '')) continue;
  let j; try { j = JSON.parse(Buffer.from(r.body, r.base64 ? 'base64' : 'utf8').toString('utf8')); } catch { continue; }
  const s2 = j?.data?.realityChannelMapObjectsByS2Cells?.mapObjectsByS2CellsAndTypes;
  if (s2) for (const c of s2) { celdasPedidas.add(c.s2CellId); for (const t of c.mapObjectsByType || []) for (const o of t.mapObjects || []) agregar(o, c.s2CellId); }
  const byId = j?.data?.gameMapObjectsByID;
  if (byId) for (const o of byId) agregar(o);
}

const lista = [...pois.values()];
writeFileSync(new URL('../captura/pois.json', import.meta.url), JSON.stringify(lista, null, 1));
const cuenta = {}; for (const p of lista) cuenta[p.tipo] = (cuenta[p.tipo] || 0) + 1;
console.log('POIs únicos:', lista.length, cuenta);
console.log('Celdas S2 consultadas:', celdasPedidas.size);
// Nivel de las celdas consultadas: el bit menos significativo marca el nivel
const niveles = {};
for (const c of celdasPedidas) { const id = BigInt.asUintN(64, BigInt(c)); let tz = 0n; while (((id >> tz) & 1n) === 0n) tz++; const nivel = 30 - Number(tz) / 2; niveles[nivel] = (niveles[nivel] || 0) + 1; }
console.log('Niveles de celdas consultadas:', niveles);
const conNombre = lista.filter(p => p.nombre).length;
console.log('Con nombre:', conNombre);
console.log('Ejemplo nodo:', lista.find(p => p.tipo === 'nodo'));
