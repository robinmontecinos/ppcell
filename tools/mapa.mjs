// Controla el mapa oficial en el Chrome de depuración.
// node tools/mapa.mjs geo <lat> <lng>          → simula ubicación y pulsa "mi ubicación"
// node tools/mapa.mjs zoom <pasos> [x y]       → rueda del mouse (pasos negativos = acercar)
// node tools/mapa.mjs drag <dx> <dy>           → arrastra el mapa desde el centro
// node tools/mapa.mjs shot <archivo.png>
import { writeFileSync } from 'node:fs';
const [cmd, ...a] = process.argv.slice(2);
const tabs = await (await fetch('http://127.0.0.1:9222/json')).json();
const page = tabs.find(t => t.type === 'page' && t.url.includes('pokemongo.com/en/map'));
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result ?? m); pend.delete(m.id); } };
await new Promise(r => ws.onopen = r);
const dormir = ms => new Promise(r => setTimeout(r, ms));
const { result: { value: dim } } = await send('Runtime.evaluate', { expression: '({w: innerWidth, h: innerHeight})', returnByValue: true });
const cx = dim.w / 2, cy = dim.h / 2;

if (cmd === 'geo') {
  const [lat, lng] = a.map(Number);
  await send('Browser.grantPermissions', { origin: 'https://pokemongo.com', permissions: ['geolocation'] });
  await send('Emulation.setGeolocationOverride', { latitude: lat, longitude: lng, accuracy: 10 });
  // busca el botón de geolocalización dentro del iframe
  const { result: { value: pos } } = await send('Runtime.evaluate', { returnByValue: true, expression: `(() => {
    const f = document.querySelector('iframe'); const fr = f.getBoundingClientRect(); const d = f.contentDocument;
    const img = [...d.querySelectorAll('img, button')].find(e => /geo-locate|ubicaci|locat/i.test((e.src||'') + (e.getAttribute('aria-label')||'') + (e.title||'')));
    if (!img) return null; const r = img.getBoundingClientRect(); return { x: fr.left + r.left + r.width/2, y: fr.top + r.top + r.height/2 };
  })()` });
  console.log('botón', pos);
  if (pos) for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: pos.x, y: pos.y, button: 'left', clickCount: 1 });
} else if (cmd === 'zoom') {
  const pasos = Number(a[0]); const x = Number(a[1] ?? cx), y = Number(a[2] ?? cy);
  for (let i = 0; i < Math.abs(pasos); i++) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: Math.sign(pasos) * 120 }); await dormir(350); }
} else if (cmd === 'drag') {
  const [dx, dy] = a.map(Number);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', clickCount: 1 });
  for (let i = 1; i <= 10; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx + dx * i / 10, y: cy + dy * i / 10, button: 'left', buttons: 1 }); await dormir(30); }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx + dx, y: cy + dy, button: 'left', clickCount: 1 });
} else if (cmd === 'shot') {
  const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(a[0], Buffer.from(r.data, 'base64'));
}
console.log('ok', cmd);
ws.close(); process.exit(0);
