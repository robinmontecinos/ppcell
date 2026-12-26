// Lanza el Chrome de depuración (perfil .chrome-perfil) con pipe CDP para poder cargar la extensión sin empaquetar.
// Mantener este proceso vivo mientras se use esa ventana. También expone el puerto 9222 para las otras herramientas.
// node tools/chrome-dev.mjs
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const EXT = fileURLToPath(new URL('../extension', import.meta.url));
const PERFIL = fileURLToPath(new URL('../.chrome-perfil', import.meta.url));

const ch = spawn(CHROME, [
  '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--remote-debugging-port=9222',
  `--user-data-dir=${PERFIL}`, '--no-first-run',
  'https://pokemongo.com/en/map', 'https://supabase.com/dashboard/project/tdnadyrojarijxvnpdvk',
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

const entrada = ch.stdio[3], salida = ch.stdio[4];
let buf = '', id = 0; const pend = new Map();
salida.on('data', d => {
  buf += d.toString();
  let i; while ((i = buf.indexOf('\0')) >= 0) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  }
});
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); entrada.write(JSON.stringify({ id: i, method, params }) + '\0'); });

await new Promise(r => setTimeout(r, 2500));
let res = await send('Extensions.loadUnpacked', { path: EXT });
console.log('loadUnpacked:', JSON.stringify(res.result || res.error));
ch.on('exit', c => { console.log('Chrome cerrado', c); process.exit(0); });

// Control local: GET http://127.0.0.1:9333/recargar → vuelve a cargar la extensión desde disco.
import { createServer } from 'node:http';
createServer(async (req, resp) => {
  if (req.url === '/recargar') {
    const id = res.result?.id;
    if (id) await send('Extensions.uninstall', { id }).catch(() => {});
    res = await send('Extensions.loadUnpacked', { path: EXT });
    console.log('recargada:', JSON.stringify(res.result || res.error));
    resp.end(JSON.stringify(res.result || res.error));
  } else resp.writeHead(404).end();
}).listen(9333, '127.0.0.1');
