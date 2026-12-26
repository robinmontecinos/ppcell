// Captura pasiva de las respuestas Fetch/XHR del mapa de Pokémon GO vía Chrome DevTools Protocol.
// Uso: node tools/captura.mjs [segundos]   (Chrome debe estar abierto con --remote-debugging-port=9222)
// No guarda cabeceras de petición (cookies/tokens), solo URL, estado, tipo y cuerpo de la respuesta.
import { writeFileSync, appendFileSync, mkdirSync } from 'node:fs';

const SEGUNDOS = Number(process.argv[2] || 240);
const SALIDA = new URL('../captura/', import.meta.url);
mkdirSync(SALIDA, { recursive: true });
const archivo = new URL('respuestas.jsonl', SALIDA);
writeFileSync(archivo, '');

const targets = await (await fetch('http://127.0.0.1:9222/json')).json();
const page = targets.find(t => t.type === 'page' && t.url.includes('pokemongo.com')) || targets.find(t => t.type === 'page');
if (!page) { console.error('No hay pestaña abierta'); process.exit(1); }
console.log('Conectado a:', page.url);

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const reqs = new Map();
let n = 0;

ws.onmessage = async ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result ?? { error: m.error }); pend.delete(m.id); return; }
  if (m.method === 'Network.responseReceived') {
    const { requestId, type, response } = m.params;
    if (['XHR', 'Fetch', 'WebSocket', 'Other'].includes(type) || /json|protobuf|octet/.test(response.mimeType))
      reqs.set(requestId, { url: response.url, status: response.status, mime: response.mimeType, type });
  } else if (m.method === 'Network.loadingFinished') {
    const r = reqs.get(m.params.requestId); if (!r) return; reqs.delete(m.params.requestId);
    const b = await send('Network.getResponseBody', { requestId: m.params.requestId });
    let body = b.body ?? null;
    if (body && body.length > 500000) body = body.slice(0, 500000) + '…[truncado]';
    appendFileSync(archivo, JSON.stringify({ t: Date.now(), ...r, base64: !!b.base64Encoded, body }) + '\n');
    n++; process.stdout.write(`\r${n} respuestas capturadas`);
  } else if (m.method === 'Network.webSocketFrameReceived') {
    appendFileSync(archivo, JSON.stringify({ t: Date.now(), type: 'wsframe', body: m.params.response.payloadData.slice(0, 200000) }) + '\n');
  }
};

ws.onopen = async () => {
  await send('Network.enable', { maxResourceBufferSize: 50e6, maxTotalBufferSize: 200e6 });
  const lib = await send('Runtime.evaluate', { returnByValue: true, expression:
    `({google: !!window.google?.maps, gver: window.google?.maps?.version, mapbox: window.mapboxgl?.version, maplibre: window.maplibregl?.version, leaflet: window.L?.version, ol: !!window.ol, scripts: [...document.scripts].map(s=>s.src).filter(Boolean)})` });
  writeFileSync(new URL('pagina.json', SALIDA), JSON.stringify(lib.result?.value ?? lib, null, 2));
  console.log(`Escuchando ${SEGUNDOS}s… muévete por el mapa.`);
  setTimeout(() => { console.log('\nFin.'); ws.close(); process.exit(0); }, SEGUNDOS * 1000);
};
