// Sube captura/pois.json a Supabase vía RPC importar_pois (solo POIs de Chile; celdas L16 = zonas escaneadas completas).
// node tools/subir.mjs
import { readFileSync } from 'node:fs';
const leer = f => Object.fromEntries(readFileSync(new URL(`../.secretos/${f}`, import.meta.url), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).map(l => l.split(/=(.*)/s).slice(0, 2)));
const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = leer('supabase.txt');
const { admin: CLAVE } = leer('claves.txt');

const nivel = c => { const id = BigInt.asUintN(64, BigInt(c)); let tz = 0n; while (((id >> tz) & 1n) === 0n) tz++; return 30 - Number(tz) / 2; };
const pois = JSON.parse(readFileSync(new URL('../captura/pois.json', import.meta.url), 'utf8')).filter(p => p.lat < -17 && p.lat > -56 && p.lng < -66 && p.lng > -76);
const celdas = [...new Set(pois.map(p => p.celdaConsulta).filter(Boolean))].map(c => ({ celda: c, nivel: nivel(c) })).filter(c => c.nivel === 16);

const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/importar_pois`, {
  method: 'POST',
  headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ p_clave: CLAVE, p_pois: pois.map(({ id, tipo, lat, lng, nombre, imagen }) => ({ id, tipo, lat, lng, nombre, imagen })), p_celdas: celdas }),
});
console.log(r.status, await r.text(), `(enviados ${pois.length} POIs, ${celdas.length} celdas)`);
