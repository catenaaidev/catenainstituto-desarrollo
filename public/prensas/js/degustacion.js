/* ===== Prensas — Degustación sin desmarques accidentales (módulo puro) =====
 *
 * Antes, volver a tocar OK / NO OK quitaba el estado en silencio (un toque de
 * más borraba la degustación). Ahora:
 *  - fijarEstado: tocar el estado que ya está NO hace nada (cambio:false);
 *  - quitarEstado: acción explícita ("Quitar");
 *  - cada cambio devuelve `previo` (copia de la fila antes) para "Deshacer";
 *  - marcarOkMasivo: "Marcar OK los N filtrados" solo toca lotes SIN degustar
 *    (nunca pisa un NO OK ya cargado).
 * Opera sobre el array `degustaciones` del documento. Sin DOM ni red. */
'use strict';

const copia = dg => (dg ? JSON.parse(JSON.stringify(dg)) : null);
const busca = (degs, lote, mes) => degs.find(d => +d.lote === +lote && +d.mes === +mes);
const vacio = dg => !dg.estado && !dg.motivo && !(dg.comentario && String(dg.comentario).trim()) && !(dg.motivo_detalle && String(dg.motivo_detalle).trim());

function podar(degs, dg) {
  if (dg && vacio(dg)) { const i = degs.indexOf(dg); if (i >= 0) degs.splice(i, 1); }
}

/** Fija 'ok' o 'nook'. Si ya estaba ese estado: {cambio:false}. */
export function fijarEstado(degs, lote, mes, estado, fecha) {
  let dg = busca(degs, lote, mes);
  if (dg && dg.estado === estado) return { cambio: false, previo: null };
  const previo = copia(dg);
  if (!dg) {
    dg = { lote: +lote, mes: +mes, fecha: fecha || null, comentario: '', estado: null, motivo: null, motivo_detalle: '' };
    degs.push(dg);
  }
  dg.estado = estado;
  if (estado !== 'nook') { dg.motivo = null; dg.motivo_detalle = ''; }
  if (!dg.fecha) dg.fecha = fecha || null;
  return { cambio: true, previo };
}

/** Quita el estado (y el motivo). {cambio:false} si no había estado. */
export function quitarEstado(degs, lote, mes) {
  const dg = busca(degs, lote, mes);
  if (!dg || !dg.estado) return { cambio: false, previo: null };
  const previo = copia(dg);
  dg.estado = null; dg.motivo = null; dg.motivo_detalle = '';
  podar(degs, dg);
  return { cambio: true, previo };
}

/** Vuelve la fila del lote/mes a como estaba (`previo` null = no existía). */
export function restaurar(degs, lote, mes, previo) {
  const dg = busca(degs, lote, mes);
  if (dg) { const i = degs.indexOf(dg); degs.splice(i, 1); }
  if (previo) degs.push(copia(previo));
}

/** Estado de un lote en el mes: 'ok' | 'nook' | null. */
export function estadoDe(degs, lote, mes) {
  const dg = busca(degs, lote, mes);
  return (dg && dg.estado) || null;
}

/** Qué haría "Marcar OK los filtrados": {aMarcar:[lotes], omitidos:[lotes con estado ya cargado]}. */
export function planOkMasivo(degs, lotes, mes) {
  const aMarcar = [], omitidos = [];
  for (const l of lotes) (estadoDe(degs, l, mes) ? omitidos : aMarcar).push(l);
  return { aMarcar, omitidos };
}

/** Marca OK los lotes sin degustar. Devuelve {n, previos} para poder revertir. */
export function marcarOkMasivo(degs, lotes, mes, fecha) {
  const { aMarcar } = planOkMasivo(degs, lotes, mes);
  const previos = [];
  for (const l of aMarcar) {
    const r = fijarEstado(degs, l, mes, 'ok', fecha);
    if (r.cambio) previos.push({ lote: l, previo: r.previo });
  }
  return { n: previos.length, previos };
}

export function deshacerMasivo(degs, mes, previos) {
  for (const p of previos) restaurar(degs, p.lote, mes, p.previo);
}

/** Lista corta para el diálogo: "101, 102, 103 y 5 más". */
export function resumenLotes(lotes, max = 12) {
  if (lotes.length <= max) return lotes.join(', ');
  return lotes.slice(0, max).join(', ') + ' y ' + (lotes.length - max) + ' más';
}
