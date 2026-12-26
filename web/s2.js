// Geometría S2 mínima (proyección cuadrática + curva de Hilbert), compatible con los ids de S2/Niantic.
// Una celda se representa como { face, i, j, level }. Los ids son BigInt sin signo (64 bits).

const D2R = Math.PI / 180, R2D = 180 / Math.PI;

// Tablas de la curva de Hilbert de S2 (orientaciones: 0 normal, 1 swap, 2 invert, 3 swap+invert)
const IJ_A_POS = [[0, 1, 3, 2], [0, 3, 1, 2], [2, 3, 1, 0], [2, 1, 3, 0]];
const POS_A_IJ = [[0, 1, 3, 2], [0, 2, 3, 1], [3, 2, 0, 1], [3, 1, 0, 2]];
const POS_A_ORIENT = [1, 0, 0, 3];

function latLngAXYZ(lat, lng) {
  const p = lat * D2R, l = lng * D2R, c = Math.cos(p);
  return [c * Math.cos(l), c * Math.sin(l), Math.sin(p)];
}
function xyzALatLng([x, y, z]) {
  return [Math.atan2(z, Math.hypot(x, y)) * R2D, Math.atan2(y, x) * R2D];
}
function caraDe([x, y, z]) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  if (ax >= ay && ax >= az) return x < 0 ? 3 : 0;
  if (ay >= az) return y < 0 ? 4 : 1;
  return z < 0 ? 5 : 2;
}
function xyzAUV(face, [x, y, z]) {
  switch (face) {
    case 0: return [y / x, z / x];
    case 1: return [-x / y, z / y];
    case 2: return [-x / z, -y / z];
    case 3: return [z / x, y / x];
    case 4: return [z / y, -x / y];
    default: return [-y / z, -x / z];
  }
}
function uvAXYZ(face, u, v) {
  switch (face) {
    case 0: return [1, u, v];
    case 1: return [-u, 1, v];
    case 2: return [-u, -v, 1];
    case 3: return [-1, -v, -u];
    case 4: return [v, -1, -u];
    default: return [v, u, -1];
  }
}
const uvAST = u => (u >= 0 ? 0.5 * Math.sqrt(1 + 3 * u) : 1 - 0.5 * Math.sqrt(1 - 3 * u));
const stAUV = s => (s >= 0.5 ? (4 * s * s - 1) / 3 : (1 - 4 * (1 - s) * (1 - s)) / 3);

/** Posición en la cara (face, s, t ∈ [0,1]) de un punto. */
export function caraST(lat, lng, face) {
  const xyz = latLngAXYZ(lat, lng);
  const f = face ?? caraDe(xyz);
  const [u, v] = xyzAUV(f, xyz);
  return { face: f, s: uvAST(u), t: uvAST(v) };
}

/** Celda de nivel `level` que contiene el punto. */
export function celdaDe(lat, lng, level) {
  const { face, s, t } = caraST(lat, lng);
  const n = 2 ** level;
  const i = Math.min(n - 1, Math.max(0, Math.floor(s * n)));
  const j = Math.min(n - 1, Math.max(0, Math.floor(t * n)));
  return { face, i, j, level };
}

/** Cuatro esquinas [lng, lat] de la celda (orden antihorario), listas para GeoJSON. */
export function esquinas({ face, i, j, level }) {
  const n = 2 ** level;
  return [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([a, b]) => {
    const [lat, lng] = xyzALatLng(uvAXYZ(face, stAUV(a / n), stAUV(b / n)));
    return [lng, lat];
  });
}

export function centro({ face, i, j, level }) {
  const n = 2 ** level;
  const [lat, lng] = xyzALatLng(uvAXYZ(face, stAUV((i + 0.5) / n), stAUV((j + 0.5) / n)));
  return [lng, lat];
}

/** Id S2 (BigInt sin signo de 64 bits). */
export function idDe({ face, i, j, level }) {
  let orient = face & 1, pos = 0n;
  for (let k = level - 1; k >= 0; k--) {
    const ij = (((i >> k) & 1) << 1) | ((j >> k) & 1);
    const p = IJ_A_POS[orient][ij];
    pos = (pos << 2n) | BigInt(p);
    orient ^= POS_A_ORIENT[p];
  }
  const L = BigInt(level);
  return (BigInt(face) << 61n) | (pos << (61n - 2n * L)) | (1n << (60n - 2n * L));
}

/** Clave corta y estable para usar en mapas/objetos (face/level/i/j). */
export const clave = c => `${c.face}/${c.level}/${c.i}/${c.j}`;

/** Celda a partir de un id S2 (acepta decimal con signo, como lo entrega el mapa oficial). */
export function celdaDesdeId(idTexto) {
  const id = BigInt.asUintN(64, BigInt(idTexto));
  const face = Number(id >> 61n);
  let tz = 0n; while (((id >> tz) & 1n) === 0n) tz++;
  const level = 30 - Number(tz) / 2;
  let orient = face & 1, i = 0, j = 0;
  for (let k = 0; k < level; k++) {
    const p = Number((id >> (59n - 2n * BigInt(k))) & 3n);
    const ij = POS_A_IJ[orient][p];
    i = (i << 1) | (ij >> 1); j = (j << 1) | (ij & 1);
    orient ^= POS_A_ORIENT[p];
  }
  return { face, i, j, level };
}

/** Celda padre en un nivel menor. */
export function padre(c, level) {
  const d = c.level - level;
  return { face: c.face, i: c.i >> d, j: c.j >> d, level };
}

/**
 * Celdas de nivel `level` que cubren el rectángulo [oeste, sur, este, norte].
 * Trabaja sobre la cara del centro (suficiente en los zooms donde se dibujan L14/L17).
 * Devuelve null si superaría `max` celdas.
 */
export function cubrir([oeste, sur, este, norte], level, max = 6000) {
  const cLat = (sur + norte) / 2, cLng = (oeste + este) / 2;
  const face = caraST(cLat, cLng).face;
  const n = 2 ** level;
  let si = Infinity, sa = -Infinity, ti = Infinity, ta = -Infinity;
  const pasos = 6;
  for (let a = 0; a <= pasos; a++) for (let b = 0; b <= pasos; b++) {
    const lat = sur + (norte - sur) * a / pasos, lng = oeste + (este - oeste) * b / pasos;
    const { s, t } = caraST(lat, lng, face);
    si = Math.min(si, s); sa = Math.max(sa, s); ti = Math.min(ti, t); ta = Math.max(ta, t);
  }
  const i0 = Math.max(0, Math.floor(si * n) - 1), i1 = Math.min(n - 1, Math.floor(sa * n) + 1);
  const j0 = Math.max(0, Math.floor(ti * n) - 1), j1 = Math.min(n - 1, Math.floor(ta * n) + 1);
  if ((i1 - i0 + 1) * (j1 - j0 + 1) > max * 2) return null;
  const out = [];
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const c = { face, i, j, level };
    const e = esquinas(c);
    const lngs = e.map(p => p[0]), lats = e.map(p => p[1]);
    if (Math.max(...lngs) < oeste || Math.min(...lngs) > este || Math.max(...lats) < sur || Math.min(...lats) > norte) continue;
    out.push(c);
    if (out.length > max) return null;
  }
  return out;
}
