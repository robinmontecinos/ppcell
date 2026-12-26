// Lee el estado de la extensión (chrome.storage.local) sin abrir el popup, vía su service worker.
// node tools/ext-estado.mjs
const ID = 'nekgcjjjonahkbfaoandmlkcbbklgekg';
const targets = await (await fetch('http://127.0.0.1:9222/json')).json();
let t = targets.find(x => x.url.startsWith(`chrome-extension://${ID}/`) && x.type === 'service_worker');
if (!t) { console.log('service worker inactivo (se despierta al capturar)'); process.exit(0); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { awaitPromise: true, returnByValue: true, expression:
  `chrome.storage.local.get(null).then(s => ({ clave: !!s.clave, stats: s.stats, pendientes: s.pendientes && Object.keys(s.pendientes.pois).length, celdasPend: s.pendientes && Object.keys(s.pendientes.celdas).length, celdasSubidas: s.celdasSubidas && Object.keys(s.celdasSubidas).length, firmas: s.firmas && Object.keys(s.firmas).length, diag: (s.diag || []).slice(-25).map(d => [new Date(d.t).toLocaleTimeString(), 'pet', d.nivelesPet.join('/'), d.celdasPet, d.tiposPet.join('+'), 'resp', d.nivelesResp.join('/'), d.celdasResp, 'obj', d.objetos].join(' ')) }))` } }));
const r = await new Promise(res => ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id === 1) res(m); });
console.log(JSON.stringify(r.result?.result?.value ?? r, null, 1));
process.exit(0);
