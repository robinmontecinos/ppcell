// Abre (o recarga) la web en el Chrome de depuración, junta errores de consola y toma captura.
// node tools/probar-web.mjs <url> <captura.png> [segundos] [ancho alto]
import { writeFileSync } from 'node:fs';
const [url, png, seg = '8', ancho, alto] = process.argv.slice(2);
let tabs = await (await fetch(`http://127.0.0.1:${process.env.CDP_PORT || 9222}/json`)).json();
let page = tabs.find(t => t.type === 'page' && t.url.startsWith(url.split('#')[0].replace(/\/$/, '')));
if (!page) page = await (await fetch(`http://127.0.0.1:${process.env.CDP_PORT || 9222}/json/new?${encodeURI(url)}`, { method: 'PUT' })).json();
await fetch(`http://127.0.0.1:${process.env.CDP_PORT || 9222}/json/activate/${page.id}`);
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result ?? m); pend.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown') console.log('EXCEPCIÓN', m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'log'].includes(m.params.type)) console.log(m.params.type, m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 400));
  if (m.method === 'Log.entryAdded' && ['error', 'warning'].includes(m.params.entry.level)) console.log('LOG', m.params.entry.level, m.params.entry.text.slice(0, 300), m.params.entry.url || '');
};
await new Promise(r => ws.onopen = r);
await send('Runtime.enable'); await send('Log.enable');
if (ancho) await send('Emulation.setDeviceMetricsOverride', { width: +ancho, height: +alto, deviceScaleFactor: 1, mobile: +ancho < 800 });
await send('Page.navigate', { url });
await new Promise(r => setTimeout(r, +seg * 1000));
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(png, Buffer.from(shot.data, 'base64'));
if (ancho) await send('Emulation.clearDeviceMetricsOverride');
console.log('captura', png);
ws.close(); process.exit(0);
