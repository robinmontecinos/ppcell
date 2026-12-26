const $ = id => document.getElementById(id);
const fmt = n => new Intl.NumberFormat('es-CL').format(n || 0);

async function pintar() {
  const { clave, pendientes, stats = {}, pausado } = await chrome.storage.local.get(['clave', 'pendientes', 'stats', 'pausado']);
  const nPend = pendientes ? Object.keys(pendientes.pois).length : 0;
  const nCeldas = pendientes ? Object.keys(pendientes.celdas).length : 0;
  $('pendientes').textContent = fmt(nPend);
  $('celdas').textContent = fmt(nCeldas);
  $('subidos').textContent = fmt(stats.subidos);
  $('nuevos').textContent = fmt(stats.nuevos);
  $('ultimo').textContent = stats.ultimoEnvio ? `Último envío: ${new Date(stats.ultimoEnvio).toLocaleString('es-CL')}` : 'Aún no se ha enviado nada.';
  // Sin consultas de pokeparadas en el último minuto en que hubo consultas de otros tipos → filtro apagado.
  const sinFiltro = stats.ultimaSinParadas && Date.now() - stats.ultimaSinParadas < 15 * 60 * 1000
    && (!stats.ultimaConParadas || stats.ultimaSinParadas - stats.ultimaConParadas > 60 * 1000);
  $('error').textContent = stats.ultimoError ? `Error: ${stats.ultimoError}` : '';
  const enMuestra = stats.ultimaMuestra && Date.now() - stats.ultimaMuestra < 15 * 60 * 1000
    && (!stats.ultimaConParadas || stats.ultimaMuestra - stats.ultimaConParadas > 60 * 1000);
  $('consejo').textContent = enMuestra
    ? 'El mapa oficial está mostrando solo una muestra de las pokeparadas. Acerca más el zoom (rueda del mouse) hasta ver las calles con detalle.'
    : sinFiltro
      ? 'Estás importando gimnasios y nodos. Para las pokeparadas, activa el filtro "PokéStops" del mapa oficial y recorre la zona otra vez.'
      : '';
  $('pausar').textContent = pausado ? 'Reanudar captura' : 'Pausar captura';
  if (clave && !$('clave').value) $('clave').placeholder = '•••••••• (guardada)';
  const est = $('estado');
  if (!clave) { est.textContent = 'Falta tu clave personal'; est.className = 'estado alerta'; }
  else if (pausado) { est.textContent = 'Captura en pausa'; est.className = 'estado alerta'; }
  else { est.textContent = 'Capturando mientras navegas el mapa'; est.className = 'estado ok'; }
}

$('guardar-clave').addEventListener('click', async () => {
  const clave = $('clave').value.trim();
  if (!clave) { $('msg-clave').textContent = 'Escribe la clave que te entregaron.'; return; }
  $('guardar-clave').disabled = true; $('msg-clave').textContent = 'Verificando…';
  try {
    const r = await chrome.runtime.sendMessage({ tipo: 'verificarClave', clave });
    if (r?.ok) { await chrome.storage.local.set({ clave }); $('clave').value = ''; $('msg-clave').textContent = 'Clave verificada y guardada.'; }
    else $('msg-clave').textContent = `No se aceptó la clave: ${r?.error || 'error desconocido'}`;
  } catch (e) { $('msg-clave').textContent = `Error: ${e.message}`; }
  $('guardar-clave').disabled = false;
  await pintar();
});

$('subir').addEventListener('click', async () => {
  $('subir').disabled = true; $('subir').textContent = 'Subiendo…';
  try { await chrome.runtime.sendMessage({ tipo: 'subirAhora' }); } catch {}
  $('subir').disabled = false; $('subir').textContent = 'Subir ahora';
  await pintar();
});

$('pausar').addEventListener('click', async () => {
  const { pausado } = await chrome.storage.local.get('pausado');
  await chrome.storage.local.set({ pausado: !pausado });
  await pintar();
});

chrome.storage.onChanged.addListener(pintar);
pintar();
