// Ejecuta SQL en el proyecto Supabase usando la sesión del dashboard abierta en el Chrome de depuración.
// node tools/sql.mjs archivo.sql     |   node tools/sql.mjs -e "select 1"
import { readFileSync } from 'node:fs';
const REF = 'tdnadyrojarijxvnpdvk';
const arg = process.argv[2];
const sql = arg === '-e' ? process.argv[3] : readFileSync(arg, 'utf8');

const tabs = await (await fetch('http://127.0.0.1:9222/json')).json();
const page = tabs.find(t => t.type === 'page' && t.url.includes('supabase.com/dashboard'));
if (!page) { console.error('Abre el dashboard de Supabase en el Chrome de depuración'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
const expr = `(async () => {
  const tok = JSON.parse(localStorage.getItem('supabase.dashboard.auth.token')).access_token;
  const r = await fetch('https://api.supabase.com/v1/projects/${REF}/database/query', {
    method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: ${JSON.stringify(sql)} }) });
  return { status: r.status, body: await r.text() };
})()`;
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }));
const res = await new Promise(r => ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id === 1) r(m); });
const v = res.result?.result?.value;
if (!v) { console.error(JSON.stringify(res)); process.exit(1); }
console.log('HTTP', v.status);
try { console.log(JSON.stringify(JSON.parse(v.body), null, 1)); } catch { console.log(v.body); }
ws.close(); process.exit(v.status < 300 ? 0 : 1);
