// Guarda la clave admin en la extensión (vía su service worker). node tools/ext-clave.mjs
import { readFileSync } from 'node:fs';
const clave = readFileSync(new URL('../.secretos/claves.txt', import.meta.url), 'utf8').replace(/^\uFEFF/, '')
  .split(/\r?\n/).find(l => l.startsWith('admin=')).split('=')[1].trim();
const targets = await (await fetch('http://127.0.0.1:9222/json')).json();
const t = targets.find(x => x.type === 'service_worker' && /^chrome-extension:\/\/[a-p]{32}\/sw\.js$/.test(x.url));
if (!t) { console.log('service worker de la extensión inactivo'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { awaitPromise: true, returnByValue: true, expression: `chrome.storage.local.set({ clave: ${JSON.stringify(clave)} }).then(() => 'ok')` } }));
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id === 1) { console.log(m.result?.result?.value); process.exit(0); } };
