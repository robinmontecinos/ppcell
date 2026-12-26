// Mundo aislado: reenvía al service worker lo que captura-main.js publica en la página.
window.addEventListener('message', async (ev) => {
  if (ev.source !== window) return;
  const tipo = ev.data?.__ppcell;
  if (tipo !== 'captura' && tipo !== 'diag') return;
  try {
    if (tipo === 'captura') await chrome.runtime.sendMessage({ tipo: 'captura', pois: ev.data.pois, celdas: ev.data.celdas, l16SinParadas: !!ev.data.l16SinParadas, muestra: !!ev.data.muestra });
    else await chrome.runtime.sendMessage({ tipo: 'diag', d: ev.data.d });
  } catch (e) {
    // La extensión se recargó: esta pestaña necesita recargarse para volver a capturar.
    if (!window.__ppcellAvisado) { window.__ppcellAvisado = true; console.warn('[PPCell] Recarga la página para reanudar la captura.', e?.message); }
  }
});
