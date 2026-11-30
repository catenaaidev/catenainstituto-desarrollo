/* ===== Prensas — Movimientos desde Lotes (módulo puro, solo lectura) =====
 *
 * Cruza las OT de trasiego de Lotes (documento de Lotes, ordenes_trabajo) con
 * los lotes de prensa por NÚMERO DE LOTE. No escribe nada ni inventa vínculos:
 *
 *  - "confirmado": el número de lote de la OT es exactamente el del lote de
 *    prensa y ese número no es ambiguo (aparece una sola vez en Prensas y a lo
 *    sumo una vez en el padrón de Lotes).
 *  - "posible": el número aparece repetido (en Prensas o en Lotes), o solo
 *    coincide el ID de lote de origen (id_texto de la OT = id_origen del lote
 *    de prensa) con otro número de lote. Se muestra, marcado, para que alguien
 *    lo verifique.
 *
 * Rol del lote en la OT: 'origen' (sale vino de ese lote), 'destino' (recibe en
 * un tanque extra) o 'corte' (es el lote resultante de un corte).
 *
 * Sin DOM ni red: se importa tal cual en los tests. */
'use strict';

import { esEjecutado } from '../../lotes/js/ot-movimientos.js';

const txt = v => (v == null ? '' : String(v).trim());
const filas = v => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []);

export const ROLES_MOV = { origen: 'Sale de este lote', destino: 'Recibe vino', corte: 'Lote del corte' };

/** Enlace a la OT en Lotes (modo órdenes). */
export const urlOT = id => `/lotes/?orden=${encodeURIComponent(id)}`;

function participantes(ot) {
  const out = [];
  for (const l of filas(ot.lotes)) {
    out.push({ lote: txt(l.lote), id_texto: txt(l.id_texto), rol: 'origen', litros: l.litros_reales ?? l.litros_previstos ?? null });
    for (const d of filas(l.destinos_extra)) out.push({ lote: txt(d.lote), id_texto: '', rol: 'destino', litros: d.litros_reales ?? d.litros ?? null });
  }
  for (const d of filas(ot.destinos_extra)) out.push({ lote: txt(d.lote), id_texto: '', rol: 'destino', litros: d.litros_reales ?? d.litros ?? null });
  const c = ot.lote_corte;
  if (c && typeof c === 'object' && txt(c.lote)) out.push({ lote: txt(c.lote), id_texto: txt(c.id_texto), rol: 'corte', litros: null });
  return out.filter(p => p.lote || p.id_texto);
}

/**
 * @param lotesPrensa  filas de Prensas (lote, id_origen)
 * @param datosLotes   documento de Lotes ({ordenes_trabajo, lotes})
 * @returns Map<claveLote, Array<{ot_id, numero, fecha, estado, plantilla, rol, litros, certeza, nota}>>
 */
export function movimientosPorLotePrensa(lotesPrensa, datosLotes) {
  const out = new Map();
  const ots = filas(datosLotes && datosLotes.ordenes_trabajo).filter(o => o.sin_movimientos !== true);
  if (!ots.length) return out;
  const cuentaPrensa = new Map(), cuentaLotes = new Map(), porIdOrigen = new Map();
  for (const l of filas(lotesPrensa)) {
    const k = txt(l.lote); if (!k) continue;
    cuentaPrensa.set(k, (cuentaPrensa.get(k) || 0) + 1);
    const io = txt(l.id_origen);
    if (io) { if (!porIdOrigen.has(io)) porIdOrigen.set(io, new Set()); porIdOrigen.get(io).add(k); }
  }
  for (const l of filas(datosLotes && datosLotes.lotes)) {
    const k = txt(l.lote); if (k) cuentaLotes.set(k, (cuentaLotes.get(k) || 0) + 1);
  }
  const poner = (k, mov) => {
    if (!out.has(k)) out.set(k, []);
    const lista = out.get(k);
    if (!lista.some(m => m.ot_id === mov.ot_id && m.rol === mov.rol)) lista.push(mov);
  };
  for (const ot of ots) {
    for (const p of participantes(ot)) {
      const base = { ot_id: txt(ot.id), numero: txt(ot.ot), fecha: txt(ot.fecha), plantilla: txt(ot.plantilla),
        estado: esEjecutado(ot) ? 'ejecutada' : 'pendiente', rol: p.rol, litros: p.litros };
      if (p.lote && cuentaPrensa.has(p.lote)) {
        const ambiguo = cuentaPrensa.get(p.lote) > 1 || (cuentaLotes.get(p.lote) || 0) > 1;
        poner(p.lote, { ...base, certeza: ambiguo ? 'posible' : 'confirmado',
          nota: ambiguo ? 'El número de lote está repetido: verificá que sea el mismo vino.' : '' });
      } else if (p.id_texto && porIdOrigen.has(p.id_texto)) {
        // Solo coincide el ID de origen: nunca "confirmado".
        for (const k of porIdOrigen.get(p.id_texto)) {
          poner(k, { ...base, certeza: 'posible', nota: `Solo coincide el ID de origen (${p.id_texto}); el lote en la OT es ${p.lote || '—'}.` });
        }
      }
    }
  }
  for (const lista of out.values()) lista.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  return out;
}
