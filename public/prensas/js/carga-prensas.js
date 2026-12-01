/* ===== Prensas — cargar análisis sin repetir, y análisis suelto (módulo puro) =====
 *
 * 1) Repetidos. Pegar dos veces la planilla del laboratorio duplicaba los
 *    análisis (confirmarCarga hacía push de todo). Misma idea que Lotes
 *    (lotes/js/carga-duplicados.js), con las columnas de Prensas: una fila está
 *    repetida si coincide EXACTAMENTE con un análisis ya cargado —o con una fila
 *    anterior del mismo pegado— en lote, fecha y cada valor medido. Un solo
 *    valor distinto alcanza para que entre (dos muestras del mismo día).
 *    Lo que el análisis guardado tenga de más (SO₂ total, micro, OT…) no cuenta.
 *
 * 2) Análisis suelto: validación del formulario con rangos "razonables".
 *    Estos rangos NO son las reglas de calidad (NO OK): un pH 4,2 es un dato
 *    válido que queda NO OK. Un pH 40 es un error de tipeo y no se guarda.
 *    Lo que supera la regla de calidad (reglas = REGLAS del front) solo avisa.
 *
 * Sin DOM ni red: se importa tal cual en los tests (runtime de Workers). */
'use strict';

/** Columnas que trae el pegado (y que el formulario suelto completa). */
export const CLAVES_ANALISIS = ['lote', 'fecha', 'etanol', 'ph', 'av', 'gluc', 'malico', 'lactico', 'at', 'azucar', 'so2l'];
const NUMERICAS = new Set(CLAVES_ANALISIS.filter(k => k !== 'fecha'));

const aNumero = v => {
  if (v === '' || v == null) return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v).trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

function normalizar(k, v) {
  if (NUMERICAS.has(k)) return aNumero(v);
  if (v == null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

/** La "huella" de un análisis: mismo lote + fecha + valores = misma huella. */
export function huellaAnalisis(a) {
  return JSON.stringify(CLAVES_ANALISIS.map(k => normalizar(k, (a || {})[k])));
}

/** Marca en cada item del preview (`{row, estado, motivo}`) los repetidos:
 *  estado 'dup' y motivo 'Ya cargado' / 'Repetido en el pegado'.
 *  Los items con error (`err`) no se miran ni cuentan como "anterior".
 *  Devuelve cuántos son repetidos. Modifica los items en el lugar. */
export function marcarRepetidos(items, existentes) {
  const cargadas = new Set((existentes || []).map(huellaAnalisis));
  const vistas = new Set();
  let n = 0;
  for (const it of items) {
    if (it.estado === 'dup') { it.estado = 'ok'; it.motivo = 'Se carga'; }   // re-analizar es idempotente
    if (it.estado === 'err') continue;
    const h = huellaAnalisis(it.row);
    if (cargadas.has(h)) { it.estado = 'dup'; it.motivo = 'Ya cargado'; n++; }
    else if (vistas.has(h)) { it.estado = 'dup'; it.motivo = 'Repetido en el pegado'; n++; }
    vistas.add(h);
  }
  return n;
}

/** Los items que sí se cargan (ni error ni repetido). */
export const itemsACargar = items => items.filter(it => it.estado !== 'err' && it.estado !== 'dup');

/** Texto del botón único: "Cargar 12 análisis" / "Cargar 1 análisis". */
export function textoBotonCarga(n) {
  return 'Cargar ' + n + ' análisis';
}

/** "3 repetidos no se cargan" / "1 repetido no se carga" ('' si 0). */
export function textoRepetidos(n) {
  if (!n) return '';
  return n === 1 ? '1 repetido no se carga' : n + ' repetidos no se cargan';
}

/** El análisis tal como se guarda en DATOS.analisis (misma forma que la carga pegada). */
export function nuevoAnalisis(r, mes) {
  return { lote: r.lote, mes: mes == null ? null : mes, fecha: r.fecha || null, etanol: r.etanol ?? null, ph: r.ph ?? null,
    av: r.av ?? null, gluc: r.gluc ?? null, malico: r.malico ?? null, lactico: r.lactico ?? null, at: r.at ?? null,
    azucar: r.azucar ?? null, revisar_av: null, brett: null, aceticas: null, lacticas: null, levaduras: null, hongos: null,
    so2l: r.so2l ?? null, so2t: r.so2t ?? null, so2molec: null, fecha_corr: null, so2_corr: null, th2: null, otro: null, ot: null };
}

/* ---------- análisis suelto ---------- */

/** Rangos físicamente posibles (no son los de calidad). av = -999 es el
 *  código de "inválida" que ya usa la plataforma. */
export const RANGOS = {
  etanol: { min: 0, max: 25, etiqueta: 'Etanol', unidad: '% v/v' },
  ph: { min: 2.5, max: 5, etiqueta: 'pH', unidad: '' },
  av: { min: 0, max: 5, etiqueta: 'AV', unidad: 'g/L', especial: -999 },
  gluc: { min: 0, max: 300, etiqueta: 'Gluc/Fruc', unidad: 'g/L' },
  malico: { min: 0, max: 10, etiqueta: 'Ác. málico', unidad: 'g/L' },
  lactico: { min: 0, max: 10, etiqueta: 'Ác. láctico', unidad: 'g/L' },
  at: { min: 0, max: 15, etiqueta: 'AT', unidad: 'g/L' },
  azucar: { min: 0, max: 300, etiqueta: 'Azúcar red.', unidad: 'g/L' },
  so2l: { min: 0, max: 200, etiqueta: 'SO₂ libre', unidad: 'ppm' },
};
const CAMPOS_MEDICION = Object.keys(RANGOS);

const fechaIso = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00'));

/**
 * Valida el formulario de análisis suelto.
 *   campos: {lote, fecha, etanol, ph, av, gluc, malico, lactico, at, azucar, so2l} (texto o número)
 *   ctx: {lotesValidos: Set<number>, reglas: REGLAS (PH_MAX, AV_MAX, GLUC_MAX, MALICO_MAX, AV_INVALIDA), existentes: []}
 * Devuelve {errores: string[], avisos: string[], analisis: fila|null, repetido: boolean}.
 */
export function validarAnalisisSuelto(campos, ctx) {
  const errores = [], avisos = [];
  const c = campos || {};
  const lote = parseInt(String(c.lote == null ? '' : c.lote).trim(), 10);
  if (!Number.isFinite(lote)) errores.push('Falta el lote.');
  else if (!ctx.lotesValidos || !ctx.lotesValidos.has(lote)) errores.push('El lote ' + lote + ' no existe en el maestro de Lotes.');
  const fecha = String(c.fecha == null ? '' : c.fecha).trim();
  if (!fecha) errores.push('Falta la fecha.');
  else if (!fechaIso(fecha)) errores.push('La fecha no es válida.');
  const vals = {};
  let alguno = false;
  for (const k of CAMPOS_MEDICION) {
    const crudo = c[k];
    if (crudo === '' || crudo == null) { vals[k] = null; continue; }
    const n = aNumero(crudo);
    const R = RANGOS[k];
    if (n === null) { errores.push(R.etiqueta + ': "' + String(crudo).trim() + '" no es un número.'); continue; }
    if (R.especial !== undefined && n === R.especial) { vals[k] = n; alguno = true; continue; }
    if (n < R.min || n > R.max) {
      errores.push(R.etiqueta + ' ' + n + ' está fuera de lo razonable (' + R.min + ' a ' + R.max + (R.unidad ? ' ' + R.unidad : '') + '). ¿Error de tipeo?');
      continue;
    }
    vals[k] = n; alguno = true;
  }
  if (!alguno && !errores.length) errores.push('Cargá al menos una medición.');
  if (errores.length) return { errores, avisos, analisis: null, repetido: false };
  const rg = ctx.reglas || {};
  if (rg.PH_MAX != null && vals.ph != null && vals.ph > rg.PH_MAX) avisos.push('pH ' + vals.ph + ' supera ' + rg.PH_MAX + ': el lote queda NO OK.');
  if (vals.av != null && ((rg.AV_INVALIDA != null && vals.av === rg.AV_INVALIDA) || (rg.AV_MAX != null && vals.av >= rg.AV_MAX))) avisos.push('AV ' + vals.av + ' fuera de regla: el lote queda NO OK.');
  if (rg.GLUC_MAX != null && vals.gluc != null && vals.gluc > rg.GLUC_MAX) avisos.push('Gluc/Fruc ' + vals.gluc + ' supera ' + rg.GLUC_MAX + ': el lote queda NO OK.');
  if (rg.MALICO_MAX != null && vals.malico != null && vals.malico > rg.MALICO_MAX) avisos.push('Málico ' + vals.malico + ' supera ' + rg.MALICO_MAX + ': el lote queda NO OK.');
  const fila = { lote, fecha, ...vals };
  const repetido = (ctx.existentes || []).some(a => huellaAnalisis(a) === huellaAnalisis(fila));
  return { errores, avisos, analisis: fila, repetido };
}
