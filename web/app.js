import * as maplibregl from './vendor/maplibre-gl.mjs';
import { celdaDe, esquinas, centro, cubrir, clave, celdaDesdeId, padre } from './s2.js';
import { agregar, estadoL14, UMBRALES_GIM, DISTANCIA_MINIMA_M, CUENTAN_PARA_GIM, distanciaM, gimnasiosEsperados } from './reglas.js';
import * as datos from './datos.js';
import { aCSV, aGeoJSON, aKML, descargar } from './exportar.js';

const $ = id => document.getElementById(id);
const fmt = n => new Intl.NumberFormat('es-CL').format(n);
const VALDIVIA = [-73.2459, -39.8142];
const ZOOM_L14 = 11.5, ZOOM_ETQ14 = 13.5, ZOOM_L17 = 15.5;
const TIPO_TXT = { pokeparada: 'Pokeparada', gimnasio: 'Gimnasio', nodo: 'Nodo energético', ruta: 'Ruta' };
const ESTADO_TXT = { idea: 'Idea', postulado: 'Postulado', aceptado: 'Aceptado', rechazado: 'Rechazado' };

const CAPAS_DEF = { l14: true, l17: true, pokeparada: true, gimnasio: true, nodo: true, plan: true, radio: false, cobertura: false };
const est = {
  pois: [], planificados: [], celdas: [],
  agg: { l14: new Map(), l17: new Map() },
  escaneadas: new Set(),          // claves de celdas L16 escaneadas
  sel14: null,                    // celda L14 seleccionada
  capas: { ...CAPAS_DEF, ...JSON.parse(localStorage.getItem('ppcell_capas') || '{}') },
  base: localStorage.getItem('ppcell_base') || 'satelite',
  clave: localStorage.getItem('ppcell_clave'),
  agregando: false,
  popup: null,
};

// ---------------------------------------------------------------- Mapa
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const map = new maplibregl.Map({
  container: 'mapa',
  center: VALDIVIA, zoom: 14, maxZoom: 21, hash: true,
  attributionControl: { compact: true },
  style: {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      satelite: { type: 'raster', tiles: [`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 19, attribution: 'Imágenes © Esri, Maxar, Earthstar Geographics' },
      refCalles: { type: 'raster', tiles: [`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 19 },
      refLugares: { type: 'raster', tiles: [`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 19 },
      calles: { type: 'raster', tiles: ['a', 'b', 'c', 'd'].map(s => `https://${s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png`), tileSize: 256, maxzoom: 20, attribution: '© OpenStreetMap, © CARTO' },
    },
    layers: [
      { id: 'fondo', type: 'background', paint: { 'background-color': '#1C2B22' } },
      { id: 'satelite', type: 'raster', source: 'satelite' },
      { id: 'refCalles', type: 'raster', source: 'refCalles', paint: { 'raster-opacity': 0.75 } },
      { id: 'refLugares', type: 'raster', source: 'refLugares' },
      { id: 'calles', type: 'raster', source: 'calles', layout: { visibility: 'none' } },
    ],
  },
});
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true }), 'bottom-right');
map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');
map.dragRotate.disable(); map.touchZoomRotate.disableRotation();

const vacio = () => ({ type: 'FeatureCollection', features: [] });
const poligono = (c, props = {}) => { const e = esquinas(c); return { type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [[...e, e[0]]] } }; };
const fijar = (id, fc) => map.getSource(id)?.setData(fc);

map.on('load', () => {
  for (const id of ['cobertura', 'c17ocup', 'c17', 'c14', 'sel14', 'c14etq', 'pois', 'plan']) map.addSource(id, { type: 'geojson', data: vacio() });

  map.addLayer({ id: 'cobertura', type: 'fill', source: 'cobertura', paint: { 'fill-color': '#1E88FF', 'fill-opacity': 0.16, 'fill-outline-color': 'rgba(30,136,255,0.6)' } });
  map.addLayer({ id: 'c17ocup', type: 'fill', source: 'c17ocup', minzoom: 14.5, paint: {
    'fill-color': ['match', ['get', 'ocup'], 'parada', '#1E88FF', 'nodo', '#E040FB', 'plan', '#FFB300', '#ffffff'],
    'fill-opacity': ['match', ['get', 'ocup'], 'plan', 0.38, 0.3] } });
  map.addLayer({ id: 'c17-borde', type: 'line', source: 'c17', minzoom: ZOOM_L17, paint: { 'line-color': 'rgba(0,0,0,0.35)', 'line-width': 2 } });
  map.addLayer({ id: 'c17', type: 'line', source: 'c17', minzoom: ZOOM_L17, paint: { 'line-color': '#B9F6CA', 'line-width': 1, 'line-opacity': 0.9 } });
  map.addLayer({ id: 'c14-borde', type: 'line', source: 'c14', minzoom: ZOOM_L14, paint: { 'line-color': 'rgba(0,0,0,0.55)', 'line-width': 5 } });
  map.addLayer({ id: 'c14', type: 'line', source: 'c14', minzoom: ZOOM_L14, paint: { 'line-color': '#00C853', 'line-width': 2.5 } });
  map.addLayer({ id: 'sel14', type: 'line', source: 'sel14', paint: { 'line-color': '#FFFFFF', 'line-width': 4, 'line-dasharray': [2, 1] } });
  map.addLayer({ id: 'radio', type: 'circle', source: 'pois', minzoom: 15, paint: {
    'circle-radius': 1, 'circle-color': 'rgba(255,255,255,0.14)', 'circle-stroke-color': 'rgba(255,255,255,0.85)', 'circle-stroke-width': 1, 'circle-pitch-alignment': 'map' } });
  map.addLayer({ id: 'pois', type: 'circle', source: 'pois', paint: {
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 14, 4.5, 17, 7, 20, 10],
    'circle-color': ['match', ['get', 'tipo'], 'pokeparada', '#1E88FF', 'gimnasio', '#FF5A3C', 'nodo', '#E040FB', '#9e9e9e'],
    'circle-stroke-color': '#ffffff', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 16, 1.6] } });
  map.addLayer({ id: 'plan', type: 'circle', source: 'plan', paint: {
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 3, 14, 5, 17, 8, 20, 11],
    'circle-color': ['match', ['get', 'estado'], 'idea', '#FFB300', 'postulado', '#FFD54F', '#BDBDBD'],
    'circle-stroke-color': '#1C2B22', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'c14etq', type: 'symbol', source: 'c14etq', minzoom: ZOOM_ETQ14, layout: {
    'text-field': ['get', 'texto'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 11, 17, 15],
    'text-line-height': 1.05, 'text-allow-overlap': false, 'text-padding': 4 },
    paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(0,0,0,0.75)', 'text-halo-width': 1.4 } });
  map.addLayer({ id: 'pois-etq', type: 'symbol', source: 'pois', minzoom: 17, layout: {
    'text-field': ['coalesce', ['get', 'nombre'], ''], 'text-font': ['Noto Sans Regular'], 'text-size': 12,
    'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-max-width': 9, 'text-optional': true },
    paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(0,0,0,0.75)', 'text-halo-width': 1.2 } });
  map.addLayer({ id: 'plan-etq', type: 'symbol', source: 'plan', minzoom: 16, layout: {
    'text-field': ['get', 'nombre'], 'text-font': ['Noto Sans Bold'], 'text-size': 12,
    'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-max-width': 9 },
    paint: { 'text-color': '#FFE082', 'text-halo-color': 'rgba(0,0,0,0.8)', 'text-halo-width': 1.3 } });

  aplicarBase(); aplicarCapas(); radioSegunLatitud();
  for (const l of ['pois', 'plan']) {
    map.on('mouseenter', l, () => { if (!est.agregando) map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', l, () => { map.getCanvas().style.cursor = ''; });
  }
  iniciarDatos();
});
map.on('moveend', () => { dibujarVista(); radioSegunLatitud(); });
map.on('error', e => console.warn('[mapa]', e.error?.message || e));

// ---------------------------------------------------------------- Dibujo
function radioSegunLatitud() {
  if (!map.getLayer('radio')) return;
  const lat = map.getCenter().lat;
  const r0 = DISTANCIA_MINIMA_M * 512 / (40075016.686 * Math.cos(lat * Math.PI / 180));   // px a zoom 0
  map.setPaintProperty('radio', 'circle-radius', ['interpolate', ['exponential', 2], ['zoom'], 0, r0, 24, r0 * 2 ** 24]);
}

function textoL14(r) {
  const s = estadoL14(r);
  if (!s.n) return r?.plan ? `0\n+${r.plan} plan` : '';
  const linea2 = s.siguiente == null ? 'máx. 3 gim' : `faltan ${s.faltan}`;
  return `${s.n} · ${s.esperado} gim\n${linea2}${r.plan ? ` · +${r.plan} plan` : ''}`;
}

/** Recalcula las celdas visibles (L14/L17) según la vista actual. */
function dibujarVista() {
  if (!map.getSource('c14')) return;
  const b = map.getBounds(), z = map.getZoom();
  const caja = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  const c14 = z >= ZOOM_L14 && est.capas.l14 ? cubrir(caja, 14, 3000) : null;
  fijar('c14', { type: 'FeatureCollection', features: (c14 || []).map(c => poligono(c)) });
  fijar('c14etq', { type: 'FeatureCollection', features: z >= ZOOM_ETQ14 && c14 ? c14.map(c => {
    const t = textoL14(est.agg.l14.get(clave(c)));
    return t ? { type: 'Feature', properties: { texto: t }, geometry: { type: 'Point', coordinates: centro(c) } } : null;
  }).filter(Boolean) : [] });
  const c17 = z >= ZOOM_L17 && est.capas.l17 ? cubrir(caja, 17, 9000) : null;
  fijar('c17', { type: 'FeatureCollection', features: (c17 || []).map(c => poligono(c)) });
}

/** Recalcula todo lo que depende de los datos (agregados, puntos, celdas ocupadas, cobertura). */
function dibujarDatos() {
  est.agg = agregar(est.pois, est.planificados);
  est.escaneadas = new Set(est.celdas.map(c => clave(celdaDesdeId(c.celda))));
  fijar('pois', { type: 'FeatureCollection', features: est.pois.filter(p => p.tipo !== 'ruta').map(p => ({
    type: 'Feature', properties: { id: p.id, tipo: p.tipo, nombre: p.nombre || null }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })) });
  fijar('plan', { type: 'FeatureCollection', features: est.planificados.filter(p => p.estado !== 'aceptado').map(p => ({
    type: 'Feature', properties: { id: p.id, nombre: p.nombre, estado: p.estado }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })) });
  const ocup = [];
  for (const r of est.agg.l17.values()) {
    const tipo = r.paradas + r.gimnasios > 0 ? 'parada' : r.nodos > 0 ? 'nodo' : r.plan > 0 ? 'plan' : null;
    if (tipo) ocup.push(poligono(r.celda, { ocup: tipo }));
  }
  fijar('c17ocup', { type: 'FeatureCollection', features: ocup });
  fijar('cobertura', { type: 'FeatureCollection', features: est.celdas.map(c => poligono(celdaDesdeId(c.celda))) });
  dibujarVista();
  if (est.sel14) inspeccionar(est.sel14);
}

function aplicarCapas() {
  const vis = (id, on) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  vis('c14', est.capas.l14); vis('c14-borde', est.capas.l14); vis('c14etq', est.capas.l14);
  vis('c17', est.capas.l17); vis('c17-borde', est.capas.l17); vis('c17ocup', est.capas.l17);
  vis('plan', est.capas.plan); vis('plan-etq', est.capas.plan);
  vis('radio', est.capas.radio); vis('cobertura', est.capas.cobertura);
  const tipos = ['pokeparada', 'gimnasio', 'nodo'].filter(t => est.capas[t]);
  const filtro = ['in', ['get', 'tipo'], ['literal', tipos]];
  for (const l of ['pois', 'pois-etq', 'radio']) map.getLayer(l) && map.setFilter(l, filtro);
  dibujarVista();
}

function aplicarBase() {
  const sat = est.base === 'satelite';
  for (const l of ['satelite', 'refCalles', 'refLugares']) map.setLayoutProperty(l, 'visibility', sat ? 'visible' : 'none');
  map.setLayoutProperty('calles', 'visibility', sat ? 'none' : 'visible');
  // En el mapa de calles (claro) las líneas claras se pierden: paleta oscura.
  map.setPaintProperty('c17', 'line-color', sat ? '#B9F6CA' : '#2E7D32');
  map.setPaintProperty('c17-borde', 'line-color', sat ? 'rgba(0,0,0,0.35)' : 'rgba(255,255,255,0)');
  map.setPaintProperty('c14', 'line-color', sat ? '#00C853' : '#1B5E20');
  map.setPaintProperty('c14-borde', 'line-color', sat ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.7)');
  map.setPaintProperty('sel14', 'line-color', sat ? '#FFFFFF' : '#1C2B22');
  for (const l of ['c14etq', 'pois-etq']) {
    map.setPaintProperty(l, 'text-color', sat ? '#ffffff' : '#1C2B22');
    map.setPaintProperty(l, 'text-halo-color', sat ? 'rgba(0,0,0,0.75)' : 'rgba(255,255,255,0.85)');
  }
  map.setPaintProperty('plan-etq', 'text-color', sat ? '#FFE082' : '#7a4f00');
  map.setPaintProperty('plan-etq', 'text-halo-color', sat ? 'rgba(0,0,0,0.8)' : 'rgba(255,255,255,0.9)');
}

// ---------------------------------------------------------------- Inspector L14
function inspeccionar(c14) {
  est.sel14 = c14;
  fijar('sel14', { type: 'FeatureCollection', features: [poligono(c14)] });
  const r = est.agg.l14.get(clave(c14));
  const s = estadoL14(r);
  const plan = r?.plan || 0;
  const ocupadas17 = [...est.agg.l17.values()].filter(x => clave(padre(x.celda, 14)) === clave(c14) && x.paradas + x.gimnasios > 0).length;
  // Sectores escaneados (16 sectores L16). Cuenta si está escaneada la propia celda, su padre L13 o el sector/su padre L15.
  const E = est.escaneadas;
  let escaneados = 0;
  if (E.has(clave(c14)) || E.has(clave(padre(c14, 13)))) escaneados = 16;
  else for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
    const s16 = { face: c14.face, level: 16, i: (c14.i << 2) + a, j: (c14.j << 2) + b };
    if (E.has(clave(s16)) || E.has(clave(padre(s16, 15)))) escaneados++;
  }
  // Escala por tramos para que las marcas 2 / 6 / 20 no se encimen.
  const TRAMOS = [[0, 0], [2, 16], [6, 40], [20, 88], [24, 100]];
  const pct = v => {
    v = Math.min(v, 24);
    for (let k = 1; k < TRAMOS.length; k++) {
      const [a, pa] = TRAMOS[k - 1], [b, pb] = TRAMOS[k];
      if (v <= b) return `${pa + (v - a) / (b - a) * (pb - pa)}%`;
    }
    return '100%';
  };
  let frase;
  if (!s.n) frase = 'Aún no hay pokeparadas. Con <strong>2</strong> aparece el primer gimnasio.';
  else if (s.siguiente == null) frase = 'Tiene el máximo de <strong>3 gimnasios</strong>.';
  else frase = `Falta${s.faltan === 1 ? '' : 'n'} <strong>${s.faltan}</strong> para el gimnasio n.º ${s.esperado + 1}.`;
  if (plan && s.siguiente != null) {
    const conPlan = gimnasiosEsperados(s.conPlan);
    frase += conPlan > s.esperado ? ` Con los ${plan} planificados se llegaría a ${conPlan}.` : ` Los ${plan} planificados aún no alcanzan.`;
  }
  const alertas = [];
  if (s.n && s.actuales !== s.esperado) alertas.push(`El mapa muestra ${s.actuales} gimnasio${s.actuales === 1 ? '' : 's'} y la regla indica ${s.esperado}. Puede haber gimnasios patrocinados o zonas sin escanear.`);
  if (escaneados < 16) alertas.push(escaneados
    ? `Solo ${escaneados} de 16 sectores de esta celda se han escaneado con el filtro PokéStops: puede haber pokeparadas que aún no están en PPCell.`
    : 'Esta celda aún no se ha escaneado con el filtro PokéStops: puede haber pokeparadas que aún no están en PPCell.');

  $('inspector').innerHTML = `
    <div class="insp-titulo"><h2>Celda de gimnasios</h2><span class="nota">nivel 14</span></div>
    <p class="insp-cifra">${s.n}<small>pokeparadas y gimnasios</small></p>
    <p class="insp-frase">${frase}</p>
    <div class="medidor" role="img" aria-label="${s.n} de 20 para el máximo de gimnasios">
      <div class="medidor-pista"><div class="medidor-plan" style="width:${pct(s.conPlan)}"></div><div class="medidor-real" style="width:${pct(s.n)}"></div></div>
      ${UMBRALES_GIM.map(u => `<div class="medidor-marca" style="left:${pct(u)}"><span>${u}</span></div>`).join('')}
    </div>
    <p class="nota medidor-leyenda">Con 2, 6 y 20 pokeparadas aparecen el 1.º, 2.º y 3.er gimnasio.</p>
    <dl class="insp-tabla">
      <div><dt>Paradas</dt><dd>${r?.paradas || 0}</dd></div>
      <div><dt>Gimnasios</dt><dd>${s.actuales}</dd></div>
      <div><dt>Nodos</dt><dd>${r?.nodos || 0}</dd></div>
      <div><dt>Planificados</dt><dd>${plan}</dd></div>
    </dl>
    <p class="nota">${ocupadas17} de 64 celdas L17 ocupadas. Los nodos no cuentan para gimnasios.</p>
    ${alertas.map(a => `<p class="insp-alerta">${a}</p>`).join('')}`;
}

// ---------------------------------------------------------------- Popups
const esc = s => String(s ?? '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]));
function cerrarPopup() { est.popup?.remove(); est.popup = null; }

function popupPoi(f, lngLat) {
  const p = est.pois.find(x => x.id === f.properties.id); if (!p) return;
  const gmaps = `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
  cerrarPopup();
  est.popup = new maplibregl.Popup({ maxWidth: '280px' }).setLngLat([p.lng, p.lat]).setHTML(`
    <div class="pop"><h3>${esc(p.nombre || TIPO_TXT[p.tipo])}</h3><p class="tipo">${TIPO_TXT[p.tipo]}</p>
    ${p.imagen ? `<img src="${esc(p.imagen)}=w400" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
    <a href="${gmaps}" target="_blank" rel="noopener">Abrir en Google Maps</a></div>`).addTo(map);
}

/** Análisis de un punto candidato: celda L17, cercanía y efecto en la L14. */
function analizar(lng, lat, ignorarId) {
  const out = [];
  const c17 = celdaDe(lat, lng, 17), r17 = est.agg.l17.get(clave(c17));
  if (r17 && r17.paradas + r17.gimnasios > 0) out.push({ t: 'Esta celda L17 ya tiene una pokeparada o gimnasio: el nuevo POI saldría como nodo energético.' });
  else if (r17 && r17.plan > (ignorarId ? 1 : 0)) out.push({ t: 'Ya hay otro punto planificado en esta celda L17: solo uno puede ser pokeparada.' });
  else out.push({ t: 'Celda L17 libre: saldría como pokeparada.', bien: true });
  let cerca = null;
  for (const p of est.pois) {
    if (Math.abs(p.lat - lat) > 0.0005 || Math.abs(p.lng - lng) > 0.0007) continue;
    const d = distanciaM({ lat, lng }, p);
    if (d < DISTANCIA_MINIMA_M && (!cerca || d < cerca.d)) cerca = { d, p };
  }
  if (cerca) out.push({ t: `Está a ${Math.round(cerca.d)} m de "${cerca.p.nombre || TIPO_TXT[cerca.p.tipo]}": podría bloquearse por cercanía.` });
  if (!(r17 && r17.paradas + r17.gimnasios > 0)) {
    const r14 = est.agg.l14.get(clave(celdaDe(lat, lng, 14)));
    const n = estadoL14(r14).n + 1, antes = gimnasiosEsperados(n - 1), despues = gimnasiosEsperados(n);
    out.push(despues > antes ? { t: `Con este punto la celda L14 llega a ${n}: aparecería el gimnasio n.º ${despues}.`, bien: true }
      : { t: `La celda L14 quedaría con ${n} pokeparadas y gimnasios.`, bien: true });
  }
  return out;
}

function popupFormPlan(lngLat, existente) {
  cerrarPopup();
  const nodo = $('tpl-form-plan').content.firstElementChild.cloneNode(true);
  const f = nodo.elements;
  if (existente) { f.nombre.value = existente.nombre; f.estado.value = existente.estado; f.notas.value = existente.notas || ''; nodo.querySelector('[data-accion=borrar]').hidden = false; }
  nodo.querySelector('.alertas').innerHTML = analizar(lngLat.lng, lngLat.lat, existente?.id).map(a => `<li class="${a.bien ? 'bien' : ''}">${esc(a.t)}</li>`).join('');
  const guardar = async (borrar) => {
    const btns = nodo.querySelectorAll('button'); btns.forEach(b => b.disabled = true);
    try {
      await datos.guardarPlanificado(est.clave, { id: existente?.id, lat: lngLat.lat, lng: lngLat.lng, nombre: f.nombre.value.trim(), estado: f.estado.value, notas: f.notas.value.trim() }, borrar);
      cerrarPopup(); avisar(borrar ? 'Punto borrado.' : 'Punto guardado.');
      est.agregando = false; pintarEdicion();
      await sincronizar();
    } catch (e) { avisar(`No se pudo guardar: ${e.message}`); btns.forEach(b => b.disabled = false); }
  };
  nodo.addEventListener('submit', e => { e.preventDefault(); guardar(false); });
  nodo.querySelector('[data-accion=borrar]').addEventListener('click', () => { if (confirm('¿Borrar este punto planificado?')) guardar(true); });
  est.popup = new maplibregl.Popup({ maxWidth: '300px', closeOnClick: false }).setLngLat(lngLat).setDOMContent(nodo).addTo(map);
  setTimeout(() => f.nombre.focus(), 50);
}

function popupPlan(f) {
  const p = est.planificados.find(x => x.id === f.properties.id); if (!p) return;
  if (est.clave) return popupFormPlan({ lng: p.lng, lat: p.lat }, p);
  cerrarPopup();
  est.popup = new maplibregl.Popup({ maxWidth: '280px' }).setLngLat([p.lng, p.lat]).setHTML(`
    <div class="pop"><h3>${esc(p.nombre)}</h3><p class="tipo">Planificado · ${ESTADO_TXT[p.estado]}</p>${p.notas ? `<p>${esc(p.notas)}</p>` : ''}
    <ul class="alertas">${analizar(p.lng, p.lat, p.id).map(a => `<li class="${a.bien ? 'bien' : ''}">${esc(a.t)}</li>`).join('')}</ul></div>`).addTo(map);
}

map.on('click', e => {
  if (est.agregando) { popupFormPlan(e.lngLat, null); return; }
  const capas = ['plan', 'pois'].filter(l => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none');
  const f = map.queryRenderedFeatures(e.point, { layers: capas })[0];
  inspeccionar(celdaDe(e.lngLat.lat, e.lngLat.lng, 14));
  if (f?.layer.id === 'plan') popupPlan(f);
  else if (f?.layer.id === 'pois') popupPoi(f, e.lngLat);
});

// ---------------------------------------------------------------- Datos
async function cargarCache() {
  [est.pois, est.planificados, est.celdas] = await Promise.all([datos.todos('pois'), datos.todos('planificados'), datos.todos('celdas_escaneadas')]);
  dibujarDatos();
  await pintarEstadoSync();
}
async function pintarEstadoSync(extra = '') {
  const u = await datos.ultimaSync();
  const cuando = u ? new Date(u).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca';
  const cuenta = t => est.pois.filter(p => p.tipo === t).length;
  $('sync-estado').textContent = `${fmt(cuenta('pokeparada'))} pokeparadas, ${fmt(cuenta('gimnasio'))} gimnasios y ${fmt(cuenta('nodo'))} nodos guardados en este dispositivo. Última actualización: ${cuando}.${extra}`;
}
let sincronizando = false;
async function sincronizar() {
  if (sincronizando) return; sincronizando = true;
  $('sincronizar').disabled = true; $('sincronizar').textContent = 'Actualizando…';
  try {
    const r = await datos.sincronizar();
    const n = Object.values(r).reduce((a, b) => a + b, 0);
    if (n) await cargarCache(); else await pintarEstadoSync();
  } catch (e) {
    await pintarEstadoSync(` No se pudo actualizar (${e.message}); se muestran los datos guardados.`);
  } finally { sincronizando = false; $('sincronizar').disabled = false; $('sincronizar').textContent = 'Actualizar'; }
}
async function iniciarDatos() {
  try { await cargarCache(); } catch (e) { console.warn(e); }
  await sincronizar();
  setInterval(() => { if (document.visibilityState === 'visible') sincronizar(); }, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sincronizar(); });
}

// ---------------------------------------------------------------- Panel: capas, base, exportar
for (const inp of document.querySelectorAll('[data-capa]')) {
  inp.checked = !!est.capas[inp.dataset.capa];
  inp.addEventListener('change', () => { est.capas[inp.dataset.capa] = inp.checked; localStorage.setItem('ppcell_capas', JSON.stringify(est.capas)); aplicarCapas(); });
}
for (const r of document.querySelectorAll('input[name=base]')) {
  r.checked = r.value === est.base;
  r.addEventListener('change', () => { est.base = r.value; localStorage.setItem('ppcell_base', est.base); if (map.isStyleLoaded()) aplicarBase(); });
}
$('sincronizar').addEventListener('click', sincronizar);
function visibles() {
  const b = map.getBounds();
  const dentro = p => b.contains([p.lng, p.lat]);
  return [est.pois.filter(dentro), est.planificados.filter(dentro)];
}
const fecha = () => new Date().toISOString().slice(0, 10);
$('exp-csv').addEventListener('click', () => descargar(`ppcell-${fecha()}.csv`, aCSV(...visibles()), 'text/csv;charset=utf-8'));
$('exp-geojson').addEventListener('click', () => descargar(`ppcell-${fecha()}.geojson`, aGeoJSON(...visibles()), 'application/geo+json'));
$('exp-kml').addEventListener('click', () => descargar(`ppcell-${fecha()}.kml`, aKML(...visibles()), 'application/vnd.google-earth.kml+xml'));

$('plegar').addEventListener('click', () => {
  const p = $('panel'), plegado = p.classList.toggle('plegado');
  $('plegar').setAttribute('aria-expanded', String(!plegado));
});
if (matchMedia('(max-width: 720px)').matches) { $('panel').classList.add('plegado'); $('plegar').setAttribute('aria-expanded', 'false'); }

let avisoT;
function avisar(texto) {
  const a = $('aviso'); a.textContent = texto; a.hidden = false;
  clearTimeout(avisoT); avisoT = setTimeout(() => { a.hidden = true; }, 3500);
}

// ---------------------------------------------------------------- Edición
function pintarEdicion() {
  $('plan-bloqueado').hidden = !!est.clave;
  $('plan-activo').hidden = !est.clave;
  $('modo-agregar').setAttribute('aria-pressed', String(est.agregando));
  $('modo-agregar').textContent = est.agregando ? 'Toca el mapa… (cancelar)' : 'Marcar punto planificado';
  document.body.classList.toggle('agregando', est.agregando);
}
$('activar-edicion').addEventListener('click', async () => {
  const c = $('clave').value.trim();
  if (!c) { $('clave-msg').textContent = 'Escribe tu clave personal.'; return; }
  $('activar-edicion').disabled = true; $('clave-msg').textContent = '';
  try {
    await datos.verificarClave(c);
    est.clave = c; localStorage.setItem('ppcell_clave', c); $('clave').value = '';
    pintarEdicion(); avisar('Modo edición activado en este dispositivo.');
  } catch (e) { $('clave-msg').textContent = e.message === 'clave inválida' ? 'La clave no es válida o fue desactivada.' : `No se pudo verificar: ${e.message}`; }
  $('activar-edicion').disabled = false;
});
$('modo-agregar').addEventListener('click', () => { est.agregando = !est.agregando; if (!est.agregando) cerrarPopup(); pintarEdicion(); });
$('cerrar-edicion').addEventListener('click', () => { est.clave = null; est.agregando = false; localStorage.removeItem('ppcell_clave'); cerrarPopup(); pintarEdicion(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && est.agregando) { est.agregando = false; pintarEdicion(); } });
pintarEdicion();

// ---------------------------------------------------------------- Búsqueda (Nominatim / OpenStreetMap)
const lista = $('buscar-resultados');
$('buscar').addEventListener('submit', async e => {
  e.preventDefault();
  const q = $('buscar-texto').value.trim(); if (!q) return;
  lista.hidden = false; lista.innerHTML = '<li class="nota" style="padding:8px 12px">Buscando…</li>';
  try {
    const c = map.getCenter();
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=es&q=${encodeURIComponent(q)}&viewbox=${c.lng - 3},${c.lat + 3},${c.lng + 3},${c.lat - 3}`;
    const res = await (await fetch(url)).json();
    lista.innerHTML = res.length ? '' : '<li class="nota" style="padding:8px 12px">Sin resultados.</li>';
    for (const r of res) {
      const li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button'; b.textContent = r.display_name;
      b.addEventListener('click', () => { map.flyTo({ center: [+r.lon, +r.lat], zoom: 16 }); lista.hidden = true; });
      li.append(b); lista.append(li);
    }
  } catch (err) { lista.innerHTML = `<li class="nota" style="padding:8px 12px">Error al buscar: ${esc(err.message)}</li>`; }
});
document.addEventListener('click', e => { if (!$('buscar').contains(e.target)) lista.hidden = true; });
