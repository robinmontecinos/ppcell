import * as maplibregl from './vendor/maplibre-gl.mjs';
import { celdaDe, esquinas, centro, cubrir, clave, celdaDesdeId, padre } from './s2.js';
import { agregar, estadoL14, UMBRALES_GIM, DISTANCIA_MINIMA_M } from './reglas.js';
import * as datos from './datos.js';
import { aCSV, aGeoJSON, aKML, descargar } from './exportar.js';
import * as prop from './propuesta.js';
import { distanciaM } from './reglas.js';

const $ = id => document.getElementById(id);
const fmt = n => new Intl.NumberFormat('es-CL').format(n);
const VALDIVIA = [-73.2459, -39.8142];
const ZOOM_L14 = 11.5, ZOOM_ETQ14 = 13.5, ZOOM_L17 = 15.5;
const TIPO_TXT = { pokeparada: 'Pokeparada', gimnasio: 'Gimnasio', nodo: 'Nodo energético', ruta: 'Ruta' };

const CAPAS_DEF = { l14: true, l17: true, pokeparada: true, gimnasio: true, nodo: true, radio: false, cobertura: false };
const est = {
  pois: [], celdas: [],
  agg: { l14: new Map(), l17: new Map() },
  escaneadas: new Set(),          // claves de celdas L16 escaneadas
  sel14: null,                    // celda L14 seleccionada
  capas: { ...CAPAS_DEF, ...JSON.parse(localStorage.getItem('ppcell_capas') || '{}') },
  base: localStorage.getItem('ppcell_base') || 'satelite',
  popup: null,
  modo: 'celdas',                 // 'celdas' | 'prop'
  prop: prop.cargar(),
  propTipo: 'gimnasio',
  propAgregando: false,
  propAnalisis: null,
  medir: { activo: false, pts: [] },
  arrastrado: false,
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
  for (const id of ['cobertura', 'c17ocup', 'c17', 'c14', 'sel14', 'c14etq', 'pois', 'prop', 'medida', 'medida-etq']) map.addSource(id, { type: 'geojson', data: vacio() });

  map.addLayer({ id: 'cobertura', type: 'fill', source: 'cobertura', paint: { 'fill-color': '#1E88FF', 'fill-opacity': 0.16, 'fill-outline-color': 'rgba(30,136,255,0.6)' } });
  map.addLayer({ id: 'c17ocup', type: 'fill', source: 'c17ocup', minzoom: 14.5, paint: {
    'fill-color': ['match', ['get', 'ocup'], 'parada', '#1E88FF', 'nodo', '#E040FB', '#ffffff'],
    'fill-opacity': 0.3 } });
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
  map.addLayer({ id: 'c14etq', type: 'symbol', source: 'c14etq', minzoom: ZOOM_ETQ14, layout: {
    'text-field': ['get', 'texto'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 11, 17, 15],
    'text-line-height': 1.05, 'text-allow-overlap': false, 'text-padding': 4 },
    paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(0,0,0,0.75)', 'text-halo-width': 1.4 } });
  map.addLayer({ id: 'pois-etq', type: 'symbol', source: 'pois', minzoom: 17, layout: {
    'text-field': ['coalesce', ['get', 'nombre'], ''], 'text-font': ['Noto Sans Regular'], 'text-size': 12,
    'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-max-width': 9, 'text-optional': true },
    paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(0,0,0,0.75)', 'text-halo-width': 1.2 } });

  // Propuesta: distancia mínima alrededor de los POI existentes y de los puntos nuevos.
  map.addLayer({ id: 'radio-prop', type: 'circle', source: 'pois', minzoom: 14, layout: { visibility: 'none' }, paint: {
    'circle-radius': 1, 'circle-color': 'rgba(255,255,255,0.06)', 'circle-stroke-color': 'rgba(255,255,255,0.7)', 'circle-stroke-width': 1, 'circle-pitch-alignment': 'map' } }, 'pois');
  map.addLayer({ id: 'prop-radio', type: 'circle', source: 'prop', paint: {
    'circle-radius': 1, 'circle-pitch-alignment': 'map',
    'circle-color': ['case', ['get', 'conflicto'], 'rgba(255,75,75,0.28)', 'rgba(255,201,60,0.18)'],
    'circle-stroke-color': ['case', ['get', 'conflicto'], '#FF4B4B', '#FFC93C'], 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'prop', type: 'circle', source: 'prop', paint: {
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 5, 16, 9, 19, 12],
    'circle-color': ['match', ['get', 'tipo'], 'pokeparada', '#1E88FF', 'gimnasio', '#FF5A3C', 'nodo', '#E040FB', '#9e9e9e'],
    'circle-stroke-color': ['case', ['get', 'conflicto'], '#FF4B4B', '#FFC93C'], 'circle-stroke-width': 3.5 } });
  map.addLayer({ id: 'prop-etq', type: 'symbol', source: 'prop', minzoom: 14, layout: {
    'text-field': ['get', 'etq'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-offset': [0, -1.5], 'text-allow-overlap': true },
    paint: { 'text-color': '#FFE082', 'text-halo-color': 'rgba(0,0,0,0.85)', 'text-halo-width': 1.4 } });
  // Herramienta de medición
  map.addLayer({ id: 'medida-linea', type: 'line', source: 'medida', filter: ['==', ['geometry-type'], 'LineString'],
    paint: { 'line-color': '#FFFFFF', 'line-width': 2.5, 'line-dasharray': [2, 1.5] } });
  map.addLayer({ id: 'medida-pts', type: 'circle', source: 'medida', filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': 4.5, 'circle-color': '#FFFFFF', 'circle-stroke-color': '#17301F', 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'medida-etq', type: 'symbol', source: 'medida-etq', layout: {
    'text-field': ['get', 'texto'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-allow-overlap': true },
    paint: { 'text-color': '#17301F', 'text-halo-color': '#CADFC5', 'text-halo-width': 3 } });

  aplicarBase(); aplicarCapas(); radioSegunLatitud(); dibujarProp();
  map.on('mouseenter', 'prop', () => { if (!est.medir.activo) map.getCanvas().style.cursor = 'grab'; });
  map.on('mouseleave', 'prop', () => { map.getCanvas().style.cursor = ''; });
  map.on('mousedown', 'prop', e => empezarArrastre(e));
  map.on('touchstart', 'prop', e => { if (e.points.length === 1) empezarArrastre(e); });
  map.on('mouseenter', 'pois', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'pois', () => { map.getCanvas().style.cursor = ''; });
  iniciarDatos();
});
map.on('moveend', () => { dibujarVista(); radioSegunLatitud(); });
map.on('error', e => console.warn('[mapa]', e.error?.message || e));

// ---------------------------------------------------------------- Dibujo
function radioSegunLatitud() {
  if (!map.getLayer('radio')) return;
  const lat = map.getCenter().lat;
  const radio = m => { const r0 = m * 512 / (40075016.686 * Math.cos(lat * Math.PI / 180));   // px a zoom 0
    return ['interpolate', ['exponential', 2], ['zoom'], 0, r0, 24, r0 * 2 ** 24]; };
  map.setPaintProperty('radio', 'circle-radius', radio(DISTANCIA_MINIMA_M));
  for (const l of ['radio-prop', 'prop-radio']) map.setPaintProperty(l, 'circle-radius', radio(est.prop.minM));
}

function textoL14(r) {
  const s = estadoL14(r);
  if (!s.n) return '';
  const linea2 = s.siguiente == null ? 'máx. 3 gim' : `faltan ${s.faltan}`;
  return `${s.n} · ${s.esperado} gim\n${linea2}`;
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
  est.agg = agregar(est.pois);
  est.escaneadas = new Set(est.celdas.map(c => clave(celdaDesdeId(c.celda))));
  fijar('pois', { type: 'FeatureCollection', features: est.pois.filter(p => p.tipo !== 'ruta').map(p => ({
    type: 'Feature', properties: { id: p.id, tipo: p.tipo, nombre: p.nombre || null }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })) });
  const ocup = [];
  for (const r of est.agg.l17.values()) {
    const tipo = r.paradas + r.gimnasios > 0 ? 'parada' : r.nodos > 0 ? 'nodo' : null;
    if (tipo) ocup.push(poligono(r.celda, { ocup: tipo }));
  }
  fijar('c17ocup', { type: 'FeatureCollection', features: ocup });
  fijar('cobertura', { type: 'FeatureCollection', features: est.celdas.map(c => poligono(celdaDesdeId(c.celda))) });
  dibujarVista();
  if (est.sel14) inspeccionar(est.sel14);
  dibujarProp();
}

function aplicarCapas() {
  const vis = (id, on) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  vis('c14', est.capas.l14); vis('c14-borde', est.capas.l14); vis('c14etq', est.capas.l14);
  vis('c17', est.capas.l17); vis('c17-borde', est.capas.l17); vis('c17ocup', est.capas.l17);
  vis('radio', est.capas.radio && est.modo !== 'prop'); vis('cobertura', est.capas.cobertura);
  vis('radio-prop', est.modo === 'prop');
  const tipos = ['pokeparada', 'gimnasio', 'nodo'].filter(t => est.capas[t]);
  const filtro = ['in', ['get', 'tipo'], ['literal', tipos]];
  for (const l of ['pois', 'pois-etq', 'radio', 'radio-prop']) map.getLayer(l) && map.setFilter(l, filtro);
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
}

// ---------------------------------------------------------------- Inspector L14
function inspeccionar(c14) {
  est.sel14 = c14;
  fijar('sel14', { type: 'FeatureCollection', features: [poligono(c14)] });
  const r = est.agg.l14.get(clave(c14));
  const s = estadoL14(r);
  const ocupadas17 = [...est.agg.l17.values()].filter(x => clave(padre(x.celda, 14)) === clave(c14) && x.paradas + x.gimnasios > 0).length;
  // Sectores escaneados (16 sectores L16). Cuenta si está escaneada la propia celda, su padre L13 o el sector/su padre L15.
  const E = est.escaneadas;
  let escaneados = 0;
  if (E.has(clave(c14)) || E.has(clave(padre(c14, 13)))) escaneados = 16;
  else for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
    const s16 = { face: c14.face, level: 16, i: (c14.i << 2) + a, j: (c14.j << 2) + b };
    if (E.has(clave(s16)) || E.has(clave(padre(s16, 15)))) escaneados++;
  }
  const ORD = ['', '1.er', '2.º', '3.er'];
  let frase;
  if (!s.n) frase = 'Sin pokeparadas todavía. Con 2 aparece el primer gimnasio.';
  else if (s.siguiente == null) frase = 'Tiene el máximo: 3 gimnasios.';
  else frase = `Falta${s.faltan === 1 ? '' : 'n'} ${s.faltan} para el ${ORD[s.esperado + 1]} gimnasio.`;
  const alertas = [];
  if (s.n && s.actuales !== s.esperado) alertas.push(`El mapa muestra ${s.actuales} gimnasio${s.actuales === 1 ? '' : 's'} y la regla indica ${s.esperado}. Puede haber gimnasios patrocinados o zonas sin escanear.`);
  if (escaneados < 16) alertas.push(escaneados
    ? `Solo ${escaneados} de 16 sectores están escaneados: puede haber pokeparadas que aún no están en PPCell.`
    : 'Esta celda aún no se ha escaneado: puede haber pokeparadas que aún no están en PPCell.');
  const escaneo = escaneados >= 16 ? '<span class="lcd-escaneo">Escaneada</span>'
    : `<span class="lcd-escaneo parcial">${escaneados ? `Escaneo ${escaneados}/16` : 'Sin escanear'}</span>`;
  const gim = k => `<svg viewBox="0 0 20 22" aria-hidden="true"><path class="${k < s.esperado ? 'lleno' : 'libre'}" stroke-width="1.6" d="M10 1.5 18.5 6.3v9.4L10 20.5 1.5 15.7V6.3z"/></svg>`;
  const seg = Array.from({ length: 20 }, (_, k) => `<i class="${k < s.n ? 'on' : ''}"></i>`).join('');
  const marcas = UMBRALES_GIM.map((u, k) => `<span style="grid-column:${(UMBRALES_GIM[k - 1] || 0) + 1} / ${u + 1}">${u}</span>`).join('');

  $('inspector').innerHTML = `
    <div class="lcd-cab"><h2>Celda de gimnasios (nivel 14)</h2>${escaneo}</div>
    <div class="lcd-cifra"><b>${s.n}</b><span>pokeparadas<br>y gimnasios</span></div>
    <div class="gims">${[0, 1, 2].map(gim).join('')}<span>${s.esperado} de 3 gimnasios</span></div>
    <div role="img" aria-label="${Math.min(s.n, 20)} de 20; con 2, 6 y 20 aparecen el 1.º, 2.º y 3.er gimnasio">
      <div class="barra">${seg}</div>
      <div class="barra-marcas" aria-hidden="true">${marcas}</div>
    </div>
    <p class="lcd-frase">${frase}</p>
    <dl class="lcd-datos">
      <div><dt>Paradas</dt><dd>${r?.paradas || 0}</dd></div>
      <div><dt>Gimnasios</dt><dd>${s.actuales}</dd></div>
      <div><dt>Nodos</dt><dd>${r?.nodos || 0}</dd></div>
      <div><dt>Celdas L17</dt><dd>${ocupadas17}<small>/64</small></dd></div>
    </dl>
    ${alertas.map(t => `<p class="lcd-alerta">${t}</p>`).join('')}`;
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

map.on('click', e => {
  if (est.arrastrado) { est.arrastrado = false; return; }
  if (est.medir.activo) { est.medir.pts.push([e.lngLat.lng, e.lngLat.lat]); dibujarMedida(); return; }
  if (est.modo === 'prop') {
    const fc = map.queryRenderedFeatures(e.point, { layers: ['prop'] })[0];
    if (fc) { popupProp(fc.properties.id); return; }
    if (est.propAgregando) { agregarPuntoProp(e.lngLat); return; }
  }
  const capas = ['pois'].filter(l => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none');
  const f = map.queryRenderedFeatures(e.point, { layers: capas })[0];
  if (est.modo === 'celdas') inspeccionar(celdaDe(e.lngLat.lat, e.lngLat.lng, 14));
  if (f?.layer.id === 'pois') popupPoi(f, e.lngLat);
});

// ---------------------------------------------------------------- Datos
async function cargarCache() {
  [est.pois, est.celdas] = await Promise.all([datos.todos('pois'), datos.todos('celdas_escaneadas')]);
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
  $('sincronizar').disabled = true; $('sincronizar').textContent = 'Actualizando…'; $('leds').dataset.estado = 'sync';
  try {
    const r = await datos.sincronizar();
    const n = Object.values(r).reduce((a, b) => a + b, 0);
    if (n) await cargarCache(); else await pintarEstadoSync();
    $('leds').dataset.estado = 'ok';
  } catch (e) {
    $('leds').dataset.estado = 'error';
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
  return est.pois.filter(dentro);
}
const fecha = () => new Date().toISOString().slice(0, 10);
$('exp-csv').addEventListener('click', () => descargar(`ppcell-${fecha()}.csv`, aCSV(visibles()), 'text/csv;charset=utf-8'));
$('exp-geojson').addEventListener('click', () => descargar(`ppcell-${fecha()}.geojson`, aGeoJSON(visibles()), 'application/geo+json'));
$('exp-kml').addEventListener('click', () => descargar(`ppcell-${fecha()}.kml`, aKML(visibles()), 'application/vnd.google-earth.kml+xml'));

$('plegar').addEventListener('click', () => {
  const p = $('panel'), plegado = p.classList.toggle('plegado');
  $('plegar').setAttribute('aria-expanded', String(!plegado));
});
if (matchMedia('(max-width: 720px)').matches) { $('panel').classList.add('plegado'); $('plegar').setAttribute('aria-expanded', 'false'); }

let avisoT;
function avisar(texto) {
  const el = $('aviso'); el.textContent = texto; el.hidden = false;
  clearTimeout(avisoT); avisoT = setTimeout(() => { el.hidden = true; }, 4000);
}

// ---------------------------------------------------------------- Pestañas
function cambiarModo(modo) {
  est.modo = modo;
  for (const [id, m] of [['tab-celdas', 'celdas'], ['tab-prop', 'prop']]) $(id).setAttribute('aria-selected', String(m === modo));
  for (const el of document.querySelectorAll('[data-modo]')) el.hidden = el.dataset.modo !== modo;
  if (modo !== 'prop') ponerAgregando(false);
  if (modo === 'prop') fijar('sel14', vacio());
  else if (est.sel14) fijar('sel14', { type: 'FeatureCollection', features: [poligono(est.sel14)] });
  cerrarPopup(); aplicarCapas(); dibujarProp();
}
$('tab-celdas').addEventListener('click', () => cambiarModo('celdas'));
$('tab-prop').addEventListener('click', () => cambiarModo('prop'));

// ---------------------------------------------------------------- Propuesta
const TIPO_PROP = { gimnasio: 'Gimnasio', pokeparada: 'Pokeparada', nodo: 'Nodo' };
function guardarProp() { prop.guardar(est.prop); dibujarProp(); }

function dibujarProp() {
  const c = est.prop, an = prop.analizar(c, est.pois);
  est.propAnalisis = an;
  const etq = prop.etiquetas(c.puntos);
  const malos = new Set(an.conflictos.map(p => p.id));
  fijar('prop', { type: 'FeatureCollection', features: c.puntos.map(p => ({ type: 'Feature',
    properties: { id: p.id, tipo: p.tipo, etq: etq.get(p.id), conflicto: malos.has(p.id) }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })) });
  const lcd = $('prop-lcd');
  const nombre = c.nombre ? esc(c.nombre) : 'Sin nombre';
  const filaTipo = (t, txt) => `<div><dt>${txt}</dt><dd>${an.cuenta[t]}</dd></div>`;
  const alertas = [
    ...an.conflictos.map(p => { const v = an.cerca.get(p.id);
      return `<button type="button" class="lcd-alerta" data-ir="${p.id}">${etq.get(p.id)} está a ${Math.round(v.d)} m de ${v.existente ? `«${esc(v.q.nombre || TIPO_TXT[v.q.tipo])}»` : etq.get(v.q.id)}. Muévelo a ${c.minM} m o más.</button>`; }),
    ...an.avisos.map(t => `<p class="lcd-alerta">${t}</p>`),
  ];
  lcd.innerHTML = `
    <div class="lcd-cab"><h2>Puntos nuevos</h2><span class="lcd-escaneo${c.nombre ? '' : ' parcial'}">${nombre}</span></div>
    <div class="lcd-cifra"><b>${an.total}</b><span>${c.max ? `de ${c.max} puntos` : 'puntos'}<br>nuevos</span></div>
    ${an.total ? `<p class="lcd-frase">${an.conflictos.length ? `${an.conflictos.length} punto${an.conflictos.length === 1 ? '' : 's'} a menos de ${c.minM} m de otro POI.` : `Todos los puntos respetan los ${c.minM} m.`}</p>`
      : '<p class="lcd-frase">Elige un tipo y toca «Agregar puntos» para marcarlos en el mapa.</p>'}
    <dl class="lcd-datos">${filaTipo('gimnasio', 'Gimnasios')}${filaTipo('pokeparada', 'Paradas')}${filaTipo('nodo', 'Nodos')}
      ${c.max ? `<div><dt>Libres</dt><dd>${Math.max(0, c.max - an.total)}</dd></div>` : ''}</dl>
    ${alertas.join('')}`;
  for (const b of lcd.querySelectorAll('[data-ir]')) b.addEventListener('click', () => {
    const p = est.prop.puntos.find(x => x.id === b.dataset.ir); if (!p) return;
    map.flyTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 17.5) }); popupProp(p.id);
  });
}

function ponerAgregando(on) {
  est.propAgregando = on;
  $('prop-agregar').setAttribute('aria-pressed', String(on));
  $('prop-agregar').textContent = on ? 'Toca el mapa para agregar (terminar)' : 'Agregar puntos';
  document.body.classList.toggle('agregando', on || est.medir.activo);
}

function agregarPuntoProp(lngLat) {
  const c = est.prop;
  if (c.max && c.puntos.length >= c.max) { avisar(`Ya hay ${c.max} puntos, el máximo que fijaste.`); return; }
  const p = { id: prop.nuevoId(), tipo: est.propTipo, lat: +lngLat.lat.toFixed(7), lng: +lngLat.lng.toFixed(7) };
  est.prop.puntos.push(p); guardarProp();
  const v = est.propAnalisis.cerca.get(p.id);
  if (v && v.d < c.minM) avisar(`Quedó a ${Math.round(v.d)} m de otro POI: muévelo a ${c.minM} m o más.`);
}

function popupProp(id) {
  const p = est.prop.puntos.find(x => x.id === id); if (!p) return;
  cerrarPopup();
  const etq = prop.etiquetas(est.prop.puntos).get(id), v = est.propAnalisis.cerca.get(id);
  const nodo = document.createElement('div'); nodo.className = 'pop';
  nodo.innerHTML = `<h3>Punto ${etq}</h3>
    <p class="tipo">${v ? `POI más cercano: ${v.existente ? esc(v.q.nombre || TIPO_TXT[v.q.tipo]) : prop.etiquetas(est.prop.puntos).get(v.q.id)}, a ${Math.round(v.d)} m${v.d < est.prop.minM ? ' (muy cerca)' : ''}.` : 'Sin otros POI cerca.'}</p>
    <label class="pop-rotulo">Tipo
      <select>${prop.PROP_TIPOS.map(t => `<option value="${t}"${t === p.tipo ? ' selected' : ''}>${TIPO_PROP[t]}</option>`).join('')}</select></label>
    <p class="tipo">${p.lat.toFixed(7)}, ${p.lng.toFixed(7)}</p>
    <button type="button" class="boton-chico oscuro">Borrar punto</button>`;
  nodo.querySelector('select').addEventListener('change', e => { p.tipo = e.target.value; guardarProp(); popupProp(id); });
  nodo.querySelector('button').addEventListener('click', () => {
    est.prop.puntos = est.prop.puntos.filter(x => x.id !== id); guardarProp(); cerrarPopup(); avisar(`Punto ${etq} borrado.`);
  });
  est.popup = new maplibregl.Popup({ maxWidth: '280px', offset: 12 }).setLngLat([p.lng, p.lat]).setDOMContent(nodo).addTo(map);
}

function empezarArrastre(e) {
  if (est.medir.activo || est.modo !== 'prop') return;
  const f = e.features?.[0]; if (!f) return;
  const p = est.prop.puntos.find(x => x.id === f.properties.id); if (!p) return;
  e.preventDefault();
  cerrarPopup();
  map.getCanvas().style.cursor = 'grabbing';
  let movido = false;
  const mover = ev => { movido = true; p.lng = +ev.lngLat.lng.toFixed(7); p.lat = +ev.lngLat.lat.toFixed(7); dibujarProp(); };
  const soltar = () => {
    map.off('mousemove', mover); map.off('touchmove', mover);
    map.getCanvas().style.cursor = '';
    if (movido) { est.arrastrado = true; setTimeout(() => { est.arrastrado = false; }, 50); guardarProp(); }
  };
  map.on('mousemove', mover); map.on('touchmove', mover);
  map.once('mouseup', soltar); map.once('touchend', soltar);
}

$('prop-nombre').value = est.prop.nombre;
$('prop-nombre').addEventListener('input', e => { est.prop.nombre = e.target.value.trim(); guardarProp(); });
$('prop-min').value = est.prop.minM;
$('prop-max').value = est.prop.max || '';
$('prop-min').addEventListener('change', e => {
  const v = Math.round(+e.target.value);
  est.prop.minM = v >= 1 && v <= 500 ? v : prop.MIN_M_DEFECTO; e.target.value = est.prop.minM;
  guardarProp(); radioSegunLatitud();
});
$('prop-max').addEventListener('change', e => {
  const v = Math.round(+e.target.value);
  est.prop.max = v > 0 ? v : 0; e.target.value = est.prop.max || '';
  guardarProp();
});
for (const r of document.querySelectorAll('input[name=prop-tipo]')) r.addEventListener('change', () => { if (r.checked) est.propTipo = r.value; });
$('prop-agregar').addEventListener('click', () => { if (est.medir.activo) terminarMedida(); ponerAgregando(!est.propAgregando); });
const nombreArchivo = sufijo => `Puntos nuevos ${(est.prop.nombre || 'sin nombre').replace(/[\\/:*?"<>|]+/g, '')}${sufijo}.csv`;
$('prop-csv').addEventListener('click', () => {
  if (!est.prop.puntos.length) { avisar('Agrega puntos antes de descargar.'); return; }
  if (!est.prop.nombre) avisar('Consejo: escribe el nombre de la comunidad; va en el archivo y en su nombre.');
  descargar(nombreArchivo(''), prop.csvBloques(est.prop), 'text/csv;charset=utf-8');
});
$('prop-mm-nuevos').addEventListener('click', () => {
  const etq = prop.etiquetas(est.prop.puntos);
  descargar(nombreArchivo(' - nuevos'), prop.csvLista(est.prop.puntos.map(p => ({ ...p, nombre: `${TIPO_PROP[p.tipo]} ${etq.get(p.id).slice(1)}` }))), 'text/csv;charset=utf-8');
});
$('prop-mm-existentes').addEventListener('click', () => {
  const lista = est.prop.puntos.length ? prop.existentesCercanos(est.prop, est.pois)
    : est.pois.filter(p => p.tipo !== 'ruta' && map.getBounds().contains([p.lng, p.lat]));
  descargar(nombreArchivo(' - existentes'), prop.csvLista(lista.map(p => ({ ...p, nombre: p.nombre || TIPO_TXT[p.tipo] }))), 'text/csv;charset=utf-8');
  avisar(`${lista.length} POI existentes ${est.prop.puntos.length ? 'a menos de 300 m de los puntos nuevos' : 'en pantalla'}.`);
});
$('prop-borrar').addEventListener('click', () => {
  if (!est.prop.puntos.length && !est.prop.nombre) return;
  if (!confirm(`¿Borrar los ${est.prop.puntos.length} puntos nuevos? No se puede deshacer.`)) return;
  est.prop = prop.nueva(est.prop); $('prop-nombre').value = ''; guardarProp(); cerrarPopup();
});

// ---------------------------------------------------------------- Medir distancias
class ControlMedir {
  onAdd() {
    this.el = document.createElement('div');
    this.el.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    this.el.innerHTML = '<button type="button" id="btn-medir" title="Medir distancias" aria-label="Medir distancias" aria-pressed="false"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" d="M3 15.5 15.5 3 21 8.5 8.5 21z M7 12l2 2 M10 9l2 2 M13 6l2 2"/></svg></button>';
    this.el.querySelector('button').addEventListener('click', () => (est.medir.activo ? terminarMedida() : empezarMedida()));
    return this.el;
  }
  onRemove() { this.el.remove(); }
}
map.addControl(new ControlMedir(), 'bottom-right');

function empezarMedida() {
  ponerAgregando(false);
  est.medir = { activo: true, pts: [] };
  $('btn-medir').setAttribute('aria-pressed', 'true');
  $('medida-chip').hidden = false; document.body.classList.add('agregando');
  cerrarPopup(); dibujarMedida();
}
function terminarMedida() {
  est.medir = { activo: false, pts: [] };
  $('btn-medir')?.setAttribute('aria-pressed', 'false');
  $('medida-chip').hidden = true; document.body.classList.toggle('agregando', est.propAgregando);
  dibujarMedida();
}
function dibujarMedida() {
  const pts = est.medir.pts;
  const feats = pts.map(c => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: c } }));
  if (pts.length > 1) feats.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts } });
  fijar('medida', { type: 'FeatureCollection', features: feats });
  let total = 0; const etqs = [];
  for (let i = 1; i < pts.length; i++) {
    const [a1, b1] = pts[i - 1], [a2, b2] = pts[i];
    const d = distanciaM({ lng: a1, lat: b1 }, { lng: a2, lat: b2 }); total += d;
    etqs.push({ type: 'Feature', properties: { texto: prop.fmtDist(d) }, geometry: { type: 'Point', coordinates: [(a1 + a2) / 2, (b1 + b2) / 2] } });
  }
  fijar('medida-etq', { type: 'FeatureCollection', features: etqs });
  $('medida-texto').textContent = !pts.length ? 'Toca el mapa para empezar a medir.'
    : pts.length === 1 ? 'Toca otro punto para medir el tramo.'
    : `Total: ${prop.fmtDist(total)}${pts.length > 2 ? ` en ${pts.length - 1} tramos` : ''}. Toca para sumar otro tramo.`;
}
$('medida-terminar').addEventListener('click', terminarMedida);
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (est.medir.activo) terminarMedida(); else if (est.propAgregando) ponerAgregando(false);
});

// ---------------------------------------------------------------- Búsqueda (Nominatim / OpenStreetMap)
const lista = $('buscar-resultados');
$('buscar').addEventListener('submit', async e => {
  e.preventDefault();
  const q = $('buscar-texto').value.trim(); if (!q) return;
  lista.hidden = false; lista.innerHTML = '<li class="nota">Buscando…</li>';
  try {
    const c = map.getCenter();
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=es&q=${encodeURIComponent(q)}&viewbox=${c.lng - 3},${c.lat + 3},${c.lng + 3},${c.lat - 3}`;
    const res = await (await fetch(url)).json();
    lista.innerHTML = res.length ? '' : '<li class="nota">Sin resultados para esa búsqueda.</li>';
    for (const r of res) {
      const li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button'; b.textContent = r.display_name;
      b.addEventListener('click', () => { map.flyTo({ center: [+r.lon, +r.lat], zoom: 16 }); lista.hidden = true; });
      li.append(b); lista.append(li);
    }
  } catch (err) { lista.innerHTML = `<li class="nota">No se pudo buscar (${esc(err.message)}). Revisa tu conexión.</li>`; }
});
document.addEventListener('click', e => { if (!$('buscar').contains(e.target)) lista.hidden = true; });
