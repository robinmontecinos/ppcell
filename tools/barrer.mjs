// Recorre el mapa oficial en zigzag (serpentina) desde la posición actual, que se toma como esquina
// noroeste del área. Úsalo un paso alejado del zoom máximo y sin filtros: así el mapa pide celdas L15
// y responde completo en L16 con pokeparadas, gimnasios y nodos.
// node tools/barrer.mjs <columnas> <filas> [pasoX=1400] [pasoY=600] [espera_ms=5500]
// node tools/barrer.mjs ir <dx> <dy>     → solo desplaza la vista (px; dx>0 este, dy>0 sur)
const modoIr = process.argv[2] === 'ir';
const [cols, filas, pasoX = 1400, pasoY = 600, espera = 5500] = process.argv.slice(modoIr ? 3 : 2).map(Number);
if (!modoIr && (!cols || !filas)) { console.log('uso: node tools/barrer.mjs <columnas> <filas> [pasoX] [pasoY] [espera_ms]'); process.exit(1); }

const tabs = await (await fetch('http://127.0.0.1:9222/json')).json();
const page = tabs.find(t => t.type === 'page' && t.url.includes('pokemongo.com/en/map'));
if (!page) { console.log('No hay pestaña del mapa oficial abierta.'); process.exit(1); }
await fetch(`http://127.0.0.1:9222/json/activate/${page.id}`);
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result ?? m); pend.delete(m.id); } };
await new Promise(r => ws.onopen = r);
// Una pestaña oculta o una ventana minimizada no dibuja y el mapa deja de consultar: traerla al frente.
const despertar = async () => {
  const { windowId } = await send('Browser.getWindowForTarget');
  if (windowId) await send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
  await send('Page.bringToFront');
};
await despertar();
const dormir = ms => new Promise(r => setTimeout(r, ms));
const { result: { value: dim } } = await send('Runtime.evaluate', { expression: '({w: innerWidth, h: innerHeight})', returnByValue: true });
const arriba = dim.w < 1000 ? 190 : 134;            // alto de las barras superiores (más altas en ventanas angostas)
const cx = dim.w / 2, cy = arriba + (dim.h - arriba) / 2;

/** Mueve la vista: dx > 0 avanza hacia el este, dy > 0 hacia el sur (en píxeles de pantalla). */
async function mover(dx, dy) {
  // se arrastra en tramos para no salir del área del mapa
  const tramos = Math.ceil(Math.max(Math.abs(dx) / 700, Math.abs(dy) / 300, 1));
  for (let t = 0; t < tramos; t++) {
    const ex = -dx / tramos, ey = -dy / tramos;
    const x0 = cx - ex / 2, y0 = cy - ey / 2;
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 8; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0 + ex * i / 8, y: y0 + ey * i / 8, button: 'left', buttons: 1 }); await dormir(25); }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x0 + ex, y: y0 + ey, button: 'left', clickCount: 1 });
    await dormir(150);
  }
}

if (modoIr) { await mover(cols, filas); console.log('ok'); process.exit(0); }

const total = cols * filas; let n = 0;
for (let f = 0; f < filas; f++) {
  for (let c = 0; c < cols; c++) {
    n++; await dormir(espera);
    if (n % 10 === 0) await despertar();
    process.stdout.write(`\r${n}/${total}`);
    if (c < cols - 1) await mover(f % 2 === 0 ? pasoX : -pasoX, 0);
  }
  if (f < filas - 1) await mover(0, pasoY);
}
await dormir(espera);
console.log('\nbarrido terminado');
process.exit(0);
