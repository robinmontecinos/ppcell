// Mini cliente CDP para la ventana de Chrome con --remote-debugging-port=9222
// node tools/cdp.mjs list
// node tools/cdp.mjs shot <filtroUrl> <archivo.png>
// node tools/cdp.mjs text <filtroUrl>            (texto visible de la página)
// node tools/cdp.mjs eval <filtroUrl> "<expr js>"
// node tools/cdp.mjs nav <filtroUrl> <url>
// node tools/cdp.mjs click <filtroUrl> <x> <y>
// node tools/cdp.mjs type <filtroUrl> "<texto>"
import { writeFileSync } from 'node:fs';

const [cmd, filtro, ...args] = process.argv.slice(2);
const tabs = await (await fetch(`http://127.0.0.1:${process.env.CDP_PORT || 9222}/json`)).json();
const pages = tabs.filter(t => t.type === 'page');
if (cmd === 'list') { for (const p of pages) console.log(p.id, '|', p.title, '|', p.url); process.exit(0); }
const page = pages.find(p => p.url.includes(filtro) || p.id === filtro);
if (!page) { console.error('No encontré pestaña con', filtro); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result ?? { error: m.error }); pend.delete(m.id); } };
await new Promise(r => ws.onopen = r);
const evaluar = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.value;

if (cmd === 'shot') {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(args[0], Buffer.from(r.data, 'base64')); console.log('ok', args[0]);
} else if (cmd === 'text') {
  console.log(await evaluar('document.body.innerText'));
} else if (cmd === 'eval') {
  console.log(JSON.stringify(await evaluar(args[0]), null, 1));
} else if (cmd === 'nav') {
  await send('Page.navigate', { url: args[0] }); console.log('navegando', args[0]);
} else if (cmd === 'click') {
  const [x, y] = args.map(Number);
  for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  console.log('click', x, y);
} else if (cmd === 'type') {
  await send('Input.insertText', { text: args[0] }); console.log('escrito');
}
ws.close(); process.exit(0);
