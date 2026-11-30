/* ===== Lotes CIW — formato condicional de las planillas (puro) =====
 *
 * Decide el nivel y el TEXTO (title) de cada celda o fila de Lotes y Análisis.
 * No define ningun umbral nuevo: usa lo que ya decidio el servidor (veredicto
 * dentro/fuera de criterios_fml; alarmas y frecuencia vencida del dashboard) y
 * el techo de SO₂ de la configuracion (criterios.js). El color nunca va solo:
 * cada nivel lleva un texto para el title y la leyenda.
 *
 *   alarma / fuera  -> rojo / naranja de siempre   (fuera de rango)
 *   atencion        -> ambar                       (a mirar)
 *   ok / dentro     -> verde suave                 (cumple) */
'use strict';

import { techoSo2OT } from './criterios.js';

export const NIVELES = {
  fuera:    'Fuera de criterio',
  atencion: 'Atención',
  dentro:   'Dentro de criterio',
};

const _num = v => {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

const ALARMAS_TXT = {
  frecuencia_vencida: 'frecuencia de análisis vencida', sin_analisis_valido: 'sin análisis válido',
  av_alerta: 'AV en alerta', so2_caida_alerta: 'SO₂ en caída', so2_no_ok: 'SO₂ fuera de criterio',
  ph_no_ok: 'pH fuera de criterio', fa_no_finalizada: 'FA sin terminar', fml_no_finalizada: 'FML sin terminar',
  reanalisis_correccion: 'reanálisis pendiente tras una corrección', control_proceso_pendiente: 'control de proceso pendiente',
};
const _alarmaTxt = c => ALARMAS_TXT[c] || String(c).replace(/_/g, ' ');

/** Nivel de una fila de Lotes segun la entrada del dashboard (null = todavia
 *  sin datos del servidor: no se pinta nada). */
export function nivelFilaLote(entrada){
  if (!entrada) return null;
  const al = Array.isArray(entrada.alarmas) ? entrada.alarmas : [];
  if (al.length) return { nivel: 'fuera', clase: 'crit', texto: 'Fuera de criterio, con alarmas: ' + al.map(_alarmaTxt).join('; ') };
  if (entrada.vencido) return { nivel: 'atencion', clase: 'venc', texto: 'Atención: frecuencia de análisis vencida' };
  return { nivel: 'dentro', clase: 'ok', texto: 'Dentro de criterio: sin alarmas' };
}

/** Nivel de una celda de Análisis. `ver` = { fuera:Set, dentro:Set } del
 *  veredicto del servidor; `techo` = techo de SO₂ libre del lote (ppm).
 *  Atencion solo para el SO₂ libre sobre el techo operativo cuando el
 *  veredicto no lo marca ya como fuera. Devuelve null si no hay nada que marcar. */
export function nivelCeldaAnalisis({ metric, valor, ver, techo }){
  if (ver && ver.fuera && ver.fuera.has(metric)) return { nivel: 'fuera', texto: NIVELES.fuera };
  if (metric === 'so2_libre'){
    const v = _num(valor);
    if (v != null && techo != null && v > techo) return { nivel: 'atencion', texto: `Atención: SO₂ libre sobre el techo de ${techo} ppm` };
  }
  if (ver && ver.dentro && ver.dentro.has(metric)) return { nivel: 'dentro', texto: NIVELES.dentro };
  return null;
}

/** El techo de SO₂ libre del lote segun la configuracion (mismo que usan las OT). */
export const techoDeLote = (config, lote) => techoSo2OT(config, lote && lote.variedad, lote && lote.proyecto);
