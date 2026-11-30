/* ===== Prensas — Correcciones de SO₂ por lote (módulo puro) =====
 *
 * Mismo cálculo que Lotes, sin copiar lógica: la fórmula de la dosis es
 * calcCorreccionSO2 (lotes/js/so2-calculo.js), el objetivo es el molecular con
 * piso (objetivoSo2Libre, lotes/js/dash-metricas.js), el techo operativo es el
 * de la OT (40 ppm, lotes/js/criterios.js) y la verificación de la dosis es
 * problemaDosisSo2 (criterios.js). Acá solo se arma la propuesta por lote de
 * prensa y se valida la hoja antes de imprimirla.
 *
 * Techo: nunca por encima de 40 ppm. Prensas permite BAJARLO en Configuración
 * (config.so2_prensas.techo, máx. 40); un valor inválido o mayor cae a 40.
 *
 * Sin DOM ni red: se importa tal cual en los tests (runtime de Workers). */
'use strict';

import { calcCorreccionSO2 } from '../../lotes/js/so2-calculo.js';
import { objetivoSo2Libre, valido } from '../../lotes/js/dash-metricas.js';
import { criteriosEfectivosJS, problemaDosisSo2, problemaObjetivoSo2 } from '../../lotes/js/criterios.js';
import { claveTiempo } from './reglas-lote.js';

export const TECHO_SO2_MAX = 40;

const num = v => {
  if (v === '' || v == null) return null;
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/** Techo vigente de Prensas: config.so2_prensas.techo entre 1 y 40; si no, 40. */
export function techoSo2Prensas(config) {
  const n = num(config && config.so2_prensas && config.so2_prensas.techo);
  return n !== null && n > 0 && n <= TECHO_SO2_MAX ? n : TECHO_SO2_MAX;
}

/** Valor del campo de Configuración: null si es válido (vacío = defecto), o el motivo. */
export function problemaTechoConfig(texto) {
  const t = String(texto == null ? '' : texto).trim();
  if (t === '') return null;
  const n = num(t);
  if (n === null || n <= 0) return 'Tiene que ser un número mayor que 0.';
  if (n > TECHO_SO2_MAX) return `No puede superar ${TECHO_SO2_MAX} ppm (techo operativo de CIW).`;
  return null;
}

/** Último valor medido (no −999) de un campo en las filas ya ordenadas por tiempo. */
function ultimoValor(filasAsc, campo) {
  for (let i = filasAsc.length - 1; i >= 0; i--) {
    const v = valido(filasAsc[i][campo]);
    if (v !== null) return { valor: v, fila: filasAsc[i] };
  }
  return null;
}

/* Redondeo hacia abajo a 1 decimal: la hoja nunca queda por encima del techo. */
const abajo1 = n => Math.floor(n * 10 + 1e-9) / 10;

export const ESTADOS_SO2 = {
  corregir: 'Corregir',
  ok: 'SO₂ en objetivo',
  sin_so2: 'Sin SO₂ libre medido',
  sin_ph: 'Sin pH (no hay objetivo)',
  sin_litros: 'Sin litros',
  vaciado: 'Vaciado',
};

/**
 * Propuesta de corrección por lote de prensa, con su último análisis.
 * `lotes` ya filtrados por año si hace falta. Devuelve una fila por lote.
 */
export function proponerCorreccionesSo2(datos, lotes) {
  const techo = techoSo2Prensas(datos && datos.config);
  const eff = criteriosEfectivosJS(datos && datos.config, null, null);
  const porLote = new Map();
  for (const a of (datos && datos.analisis) || []) {
    const k = String(a.lote ?? '').trim();
    if (!k) continue;
    if (!porLote.has(k)) porLote.set(k, []);
    porLote.get(k).push(a);
  }
  return (lotes || []).map(l => {
    const k = String(l.lote ?? '').trim();
    const asc = (porLote.get(k) || []).slice()
      .map((r, i) => [r, i])
      .sort((x, y) => claveTiempo(x[0]).localeCompare(claveTiempo(y[0])) || x[1] - y[1])
      .map(x => x[0]);
    const so2 = ultimoValor(asc, 'so2l'), ph = ultimoValor(asc, 'ph');
    const litros = num(l.litros);
    const fila = { lote: l.lote, variedad: l.variedad || '', prensa: l.prensa || '', litros,
      so2l: so2 ? so2.valor : null, fecha_so2: so2 ? (so2.fila.fecha || '') : '',
      ph: ph ? ph.valor : null, techo, objetivo: null, objetivo_molecular: null,
      mbk_g: null, ml: null, estado: '', motivo: '' };
    if (litros === 0) { fila.estado = 'vaciado'; fila.motivo = 'Lote vaciado (0 L)'; return fila; }
    if (!so2) { fila.estado = 'sin_so2'; fila.motivo = 'No hay un SO₂ libre medido en sus análisis.'; return fila; }
    if (!ph) { fila.estado = 'sin_ph'; fila.motivo = 'No hay pH medido: sin pH no se calcula el objetivo molecular.'; return fila; }
    if (litros === null || litros < 0) { fila.estado = 'sin_litros'; fila.motivo = 'El lote no tiene litros cargados.'; return fila; }
    const molecular = objetivoSo2Libre(ph.valor, eff);
    fila.objetivo_molecular = molecular;
    // Igual que objetivoSo2LibreOT del servidor: el objetivo de la OT nunca pasa del techo.
    const objetivo = Math.min(TECHO_SO2_MAX, techo, molecular);
    fila.objetivo = objetivo;
    const r = calcCorreccionSO2(so2.valor, objetivo, litros, ph.valor);
    if (!r || r.diferencia <= 0) { fila.estado = 'ok'; fila.motivo = `Ya está en ${so2.valor} ppm; objetivo ${objetivo.toFixed(1)}.`; return fila; }
    fila.mbk_g = abajo1(r.mbk_a_agregar);
    fila.ml = abajo1(r.ml_exactos);
    fila.estado = 'corregir';
    fila.motivo = molecular > objetivo
      ? `El objetivo molecular (${molecular.toFixed(1)} ppm) supera el techo: se limita a ${objetivo.toFixed(1)}.`
      : 'Objetivo molecular a ese pH.';
    return fila;
  });
}

/** Filas de la hoja "Acción rápida" (modo por lote) a partir de las propuestas elegidas. */
export function filasHojaSo2(propuestas, anio) {
  return (propuestas || []).filter(p => p.estado === 'corregir').map(p => ({
    lote: p.lote, anio: String(anio || ''),
    vasija: `Lote completo · ${p.litros} L · SO₂ ${p.so2l} → ${Number(p.objetivo).toFixed(1)} ppm`,
    recip: '1', sol: 'Sol 1.030', ml: String(p.ml),
    so2: { actual: p.so2l, objetivo: p.objetivo, litros: p.litros, techo: p.techo },
  }));
}

/** Problemas de la hoja por lote antes de imprimir ('' = sin problemas). */
export function problemasHojaSo2(filas) {
  const out = [];
  for (const f of filas || []) {
    const m = f && f.so2;
    if (!m) continue;
    const ml = num(f.ml);
    const techo = Math.min(TECHO_SO2_MAX, num(m.techo) ?? TECHO_SO2_MAX);
    const p1 = problemaObjetivoSo2(num(m.actual), num(m.objetivo), techo);
    if (p1) { out.push(`Lote ${f.lote}: ${p1}`); continue; }
    if (ml === null || ml < 0) { out.push(`Lote ${f.lote}: mL inválidos.`); continue; }
    const p2 = problemaDosisSo2(num(m.actual), num(m.litros), { mbk_g: null, ml_solucion: ml }, techo);
    if (p2) out.push(`Lote ${f.lote}: ${p2}`);
  }
  return out;
}
