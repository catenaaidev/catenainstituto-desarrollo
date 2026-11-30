/* ===== Prensas — formato condicional de celdas (módulo puro) =====
 *
 * Colorea según las reglas que YA existen (shared/reglas-alertas.js, en
 * REGLAS de app.js): no define umbrales propios.
 *   rojo  = fuera de regla (NO OK);  ámbar = atención / por vencer;
 *   verde = dentro de regla (OK);    null  = sin dato o sin regla.
 * Cada resultado trae un texto: la celda lo muestra en su title/aria-label,
 * así el estado no depende solo del color.
 *
 * `R` es REGLAS de app.js: PH_MAX, AV_MAX, AV_ATENCION, GLUC_MAX, MALICO_MAX,
 * AV_INVALIDA, VENCIDO_DIAS, PROXIMO_DIAS. */
'use strict';

const n = v => {
  if (v === '' || v == null) return null;
  const x = parseFloat(String(v).replace(',', '.'));
  return Number.isNaN(x) ? null : x;
};
const r = (estado, texto) => ({ estado, texto });

export const ETIQUETA_ESTADO = { rojo: 'Fuera de regla', ambar: 'Atención', ok: 'OK' };

/** Estado de UN valor de análisis. k: ph | av | gluc | malico. */
export function estadoAnalisis(k, valor, R) {
  const v = n(valor);
  if (v === null) return null;
  if (k === 'ph') return v > R.PH_MAX ? r('rojo', `Fuera de regla: pH ${v} > ${R.PH_MAX}`) : r('ok', `OK: pH ${v} ≤ ${R.PH_MAX}`);
  if (k === 'av') {
    if (v === R.AV_INVALIDA) return r('rojo', 'Fuera de regla: AV −999 (medición inválida)');
    if (v >= R.AV_MAX) return r('rojo', `Fuera de regla: AV ${v} ≥ ${R.AV_MAX} g/L`);
    if (v > R.AV_ATENCION) return r('ambar', `Atención: AV ${v} > ${R.AV_ATENCION} g/L`);
    return r('ok', `OK: AV ${v} ≤ ${R.AV_ATENCION} g/L`);
  }
  if (k === 'gluc') return v > R.GLUC_MAX ? r('rojo', `Fuera de regla: Gluc/Fruc ${v} > ${R.GLUC_MAX} g/L`) : r('ok', `OK: Gluc/Fruc ${v} ≤ ${R.GLUC_MAX} g/L`);
  if (k === 'malico') return v > R.MALICO_MAX ? r('rojo', `Fuera de regla: málico ${v} > ${R.MALICO_MAX} g/L`) : r('ok', `OK: málico ${v} ≤ ${R.MALICO_MAX} g/L`);
  return null;
}

/** Estado del lote (celda "Lote") a partir de su evaluación (evaluarLotes de app.js). */
export function estadoLote(f, R) {
  if (!f || f.sinAnalisis) return null;
  if (f.noOk) return r('rojo', `Fuera de regla: ${f.criterios || 'NO OK'}`);
  if (f.vencido) return r('ambar', `Atención: análisis vencido (${f.dias} días, límite ${R.VENCIDO_DIAS})`);
  const atencion = f.av != null && f.av !== R.AV_INVALIDA && f.av > R.AV_ATENCION;
  if (atencion) return r('ambar', `Atención: AV ${f.av} > ${R.AV_ATENCION} g/L`);
  if (f.proximo) return r('ambar', `Atención: próximo a vencer (${f.dias} días, vence a los ${R.VENCIDO_DIAS})`);
  return r('ok', 'OK: dentro de todas las reglas');
}
