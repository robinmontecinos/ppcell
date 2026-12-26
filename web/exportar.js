// Exportación de POIs y planificados a CSV, GeoJSON y KML.
import { celdaDe, idDe } from './s2.js';

function filas(pois, planificados) {
  const out = [];
  for (const p of pois) out.push({ tipo: p.tipo, nombre: p.nombre || '', estado: 'existente', lat: p.lat, lng: p.lng, id: p.id, notas: '' });
  for (const p of planificados) out.push({ tipo: 'planificado', nombre: p.nombre || '', estado: p.estado, lat: p.lat, lng: p.lng, id: p.id, notas: p.notas || '' });
  const token = c => idDe(c).toString(16).padStart(16, '0').replace(/0+$/, '');   // token S2 estándar
  for (const f of out) { f.s2_l14 = token(celdaDe(f.lat, f.lng, 14)); f.s2_l17 = token(celdaDe(f.lat, f.lng, 17)); }
  return out;
}

const escCsv = v => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const escXml = v => String(v ?? '').replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

export function aCSV(pois, planificados) {
  const f = filas(pois, planificados);
  const cols = ['tipo', 'nombre', 'estado', 'lat', 'lng', 's2_l14', 's2_l17', 'notas', 'id'];
  return '\uFEFF' + [cols.join(','), ...f.map(r => cols.map(c => escCsv(r[c])).join(','))].join('\n');
}

export function aGeoJSON(pois, planificados) {
  return JSON.stringify({
    type: 'FeatureCollection',
    features: filas(pois, planificados).map(({ lat, lng, ...props }) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties: props })),
  });
}

export function aKML(pois, planificados) {
  const colores = { pokeparada: 'ffff881e', gimnasio: 'ff3d4dff', nodo: 'fffb40e0', ruta: 'ff888888', planificado: 'ff00b3ff' };
  const estilos = Object.entries(colores).map(([k, c]) => `<Style id="${k}"><IconStyle><color>${c}</color><scale>0.8</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon></IconStyle></Style>`).join('');
  const marcas = filas(pois, planificados).map(f => `<Placemark><name>${escXml(f.nombre || f.tipo)}</name><description>${escXml(`${f.tipo} · ${f.estado}${f.notas ? ' · ' + f.notas : ''}`)}</description><styleUrl>#${f.tipo}</styleUrl><Point><coordinates>${f.lng},${f.lat},0</coordinates></Point></Placemark>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>PPCell</name>${estilos}\n${marcas}\n</Document></kml>`;
}

export function descargar(nombre, contenido, tipo) {
  const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nombre });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
