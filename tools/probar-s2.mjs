// Valida web/s2.js contra los ids de celda L16 que entregó el mapa oficial para cada POI capturado.
import { readFileSync } from 'node:fs';
import { celdaDe, idDe, celdaDesdeId, padre, esquinas, cubrir, clave } from '../web/s2.js';

const pois = JSON.parse(readFileSync(new URL('../captura/pois.json', import.meta.url), 'utf8'));
let ok = 0, mal = 0, ida = 0;
const nivel = s => { const id = BigInt.asUintN(64, BigInt(s)); let tz = 0n; while (((id >> tz) & 1n) === 0n) tz++; return 30 - Number(tz) / 2; };
for (const p of pois) {
  if (!p.celdaConsulta) continue;
  const L = nivel(p.celdaConsulta);
  const esperado = BigInt.asUintN(64, BigInt(p.celdaConsulta));
  const c = celdaDe(p.lat, p.lng, L);
  if (idDe(c) === esperado) ok++; else { mal++; if (mal < 4) console.log('MAL', p.lat, p.lng, L, idDe(c), esperado); }
  const back = celdaDesdeId(p.celdaConsulta);
  if (clave(back) === clave(c)) ida++;
}
console.log(`id calculado = id oficial: ${ok} ok, ${mal} mal; id→celda ida y vuelta: ${ida}`);
const c17 = celdaDe(-39.8142, -73.2459, 17);
console.log('padre L14 == celdaDe L14:', clave(padre(c17, 14)) === clave(celdaDe(-39.8142, -73.2459, 14)));
console.log('esquinas L17 Valdivia:', esquinas(c17).map(p => p.map(v => v.toFixed(6)).join(',')).join(' | '));
const cov = cubrir([-73.26, -39.825, -73.23, -39.805], 17);
console.log('cobertura L17 (3km x 2km):', cov?.length, ' L14:', cubrir([-73.26, -39.825, -73.23, -39.805], 14)?.length);
