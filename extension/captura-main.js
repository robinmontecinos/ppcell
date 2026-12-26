// Se ejecuta en el mundo MAIN del mapa oficial. Observa (sin modificar) las respuestas GraphQL
// que el propio mapa recibe y extrae POIs + celdas S2 consultadas. No hace peticiones propias.
(() => {
  if (window.__ppcellCaptura) return;
  window.__ppcellCaptura = true;

  const TIPOS = { PGO_POKESTOP: 'pokeparada', PGO_GYM: 'gimnasio', PGO_POWERSPOT: 'nodo', PGO_ROUTE: 'ruta' };
  const RE_CELDA = /^-?\d{15,20}$/;

  function nivelCelda(id) {
    try {
      let v = BigInt.asUintN(64, BigInt(id));
      if (v === 0n) return -1;
      let tz = 0;
      while ((v & 1n) === 0n) { v >>= 1n; tz++; }
      return 30 - tz / 2;
    } catch { return -1; }
  }

  function poiDe(o) {
    const tipo = TIPOS[o?.mapObjectType];
    if (!tipo) return null;
    const d = o.pgoPokestop || o.pgoGym || o.pgoPowerspot || o.pgoRoute;
    const loc = d?.location || d?.startLocation;
    if (!loc || typeof loc.latitude !== 'number') return null;
    return { id: o.id, tipo, lat: loc.latitude, lng: loc.longitude, nombre: d.name || null, imagen: d.imageUrl || null };
  }

  /**
   * Lee de la petición qué tipos de POI se pidieron por celda:
   * variables.realityChannelMapObjectsByS2CellsInput.sourcesByS2Cells[] = { s2CellId, sources: [{ name, dropTypes: [...] }] }
   * Devuelve Map(celda → Set(tipos)). Búsqueda genérica por si cambia el nombre de las variables.
   */
  function tiposPorCelda(body) {
    const out = new Map();
    if (!body || typeof body !== 'string' || !body.includes('s2CellId')) return out;
    let j; try { j = JSON.parse(body); } catch { return out; }
    const visitar = (x, prof) => {
      if (prof > 8 || x == null || typeof x !== 'object') return;
      if (Array.isArray(x)) { for (const e of x) visitar(e, prof + 1); return; }
      if (typeof x.s2CellId === 'string' && RE_CELDA.test(x.s2CellId) && Array.isArray(x.sources)) {
        const tipos = out.get(x.s2CellId) || new Set();
        for (const s of x.sources) for (const t of s?.dropTypes || []) tipos.add(t);
        out.set(x.s2CellId, tipos);
        return;
      }
      for (const k in x) visitar(x[k], prof + 1);
    };
    visitar(j, 0);
    return out;
  }

  function procesar(texto, cuerpoPeticion) {
    if (typeof texto !== 'string' || !(texto.includes('MapObjectsByS2Cells') || texto.includes('gameMapObjectsByID'))) return;
    let j; try { j = JSON.parse(texto); } catch { return; }
    const pois = [];
    const s2 = j?.data?.realityChannelMapObjectsByS2Cells?.mapObjectsByS2CellsAndTypes;
    let respuestaConParadas = false;
    if (Array.isArray(s2)) for (const c of s2) {
      for (const t of c?.mapObjectsByType || []) {
        if (t?.type === 'PGO_POKESTOP') respuestaConParadas = true;
        for (const o of t?.mapObjects || []) { const p = poiDe(o); if (p) pois.push(p); }
      }
    }
    const porId = j?.data?.gameMapObjectsByID;
    if (Array.isArray(porId)) for (const o of porId) { const p = poiDe(o); if (p) pois.push(p); }

    // Una celda cuenta como "escaneada" solo si la consulta pidió pokeparadas para ella y es de nivel ≥ 13
    // (el mapa hace una consulta por tipo; solo pide pokeparadas con el filtro PokéStops activo, y con poco
    // zoom usa celdas grandes y devuelve solo una muestra).
    // Medido: una consulta L13 con PokéStops devolvió 40 de 141 pokeparadas (muestra); las L16 vienen completas.
    // Medido después: a un paso del zoom máximo el mapa pide celdas L15, pero la respuesta llega desglosada
    // en celdas L16 (completa, ~4 objetos por celda L15). Si toda la respuesta viene en L16 o más fino, la
    // consulta está completa y la celda pedida (≥ L15) cuenta como escaneada.
    const NIVEL_MIN = 16;
    const tipos = tiposPorCelda(cuerpoPeticion);
    const nivelMinResp = Array.isArray(s2) && s2.length ? Math.min(...s2.map(c => nivelCelda(c.s2CellId))) : -1;
    const respuestaFina = nivelMinResp >= NIVEL_MIN;
    const celdasL16 = [];
    let l16SinParadas = false, muestra = false;
    if (tipos.size) {
      for (const [c, t] of tipos) {
        const n = nivelCelda(c);
        const completa = n >= NIVEL_MIN || (n >= 15 && respuestaFina);
        if (!completa) { if (t.has('PGO_POKESTOP')) muestra = true; continue; }
        if (t.has('PGO_POKESTOP')) celdasL16.push({ celda: c, nivel: n }); else l16SinParadas = true;
      }
    } else if (respuestaConParadas && Array.isArray(s2)) {
      // Sin cuerpo de petición legible: si la respuesta trae pokeparadas, la consulta las pidió.
      for (const c of s2) { const n = c?.s2CellId ? nivelCelda(c.s2CellId) : -1; if (n >= NIVEL_MIN) celdasL16.push({ celda: String(c.s2CellId), nivel: n }); }
    }
    // Diagnóstico: resumen de la consulta (niveles y tipos pedidos, objetos recibidos).
    if (Array.isArray(s2) || tipos.size) {
      const nivelesPet = [...new Set([...tipos.keys()].map(nivelCelda))];
      const tiposPet = [...new Set([...tipos.values()].flatMap(t => [...t]))];
      const nivelesResp = Array.isArray(s2) ? [...new Set(s2.map(c => nivelCelda(c.s2CellId)))] : [];
      window.postMessage({ __ppcell: 'diag', d: { t: Date.now(), nivelesPet, tiposPet, celdasPet: tipos.size, nivelesResp, celdasResp: s2?.length || 0, objetos: pois.length } }, location.origin);
    }
    if (pois.length || celdasL16.length || l16SinParadas || muestra)
      window.postMessage({ __ppcell: 'captura', pois, celdas: celdasL16, l16SinParadas: l16SinParadas && !celdasL16.length, muestra }, location.origin);
  }

  // --- XMLHttpRequest ---
  const XO = XMLHttpRequest.prototype.open, XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, url) { this.__ppcellUrl = String(url); return XO.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function (body) {
    if (this.__ppcellUrl && this.__ppcellUrl.includes('graphql')) {
      this.addEventListener('load', () => {
        try { if (!this.responseType || this.responseType === 'text') procesar(this.responseText, typeof body === 'string' ? body : null); } catch {}
      });
    }
    return XS.apply(this, arguments);
  };

  // --- fetch ---
  const F = window.fetch;
  window.fetch = async function (input, init) {
    const resp = await F.apply(this, arguments);
    try {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.includes('graphql')) {
        const body = typeof init?.body === 'string' ? init.body : null;
        resp.clone().text().then(t => procesar(t, body)).catch(() => {});
      }
    } catch {}
    return resp;
  };
})();
