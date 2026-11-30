/* ===== Lotes CIW — "escondite": volver una OT ejecutada a pendiente (puro) =====
 *
 * Caso EXCEPCIONAL y solo para administradores (el servidor lo vuelve a
 * exigir: src/lotes/motores/proteccion-ot.ts). Marca la OT con
 * `reversion: { motivo, autor, fecha }` y la deja PENDIENTE junto con sus
 * movimientos.
 *
 * Efectos en los lotes:
 *   - Los que siguen EXACTAMENTE como los dejo la OT vuelven a su `antes`
 *     (planDeshacer/aplicarDeshacer de ot-deshacer.js, que tambien reabre o
 *     borra las mermas) y se les limpia `aplicado`, asi la OT se puede volver
 *     a confirmar.
 *   - Los que alguien cambio despues (otra OT, la grilla) NO se tocan: el
 *     efecto queda y su `aplicado` tambien, para que reconfirmar no lo sume
 *     dos veces. `planReversion().sinDeshacer` los lista para pedir una
 *     confirmacion explicita antes de seguir. */
'use strict';

import { planDeshacer, aplicarDeshacer } from './ot-deshacer.js';
import { movIdsDeOT } from './ot-achique.js';
import { extrasDeOT } from './ot-destinos.js';
import { esEjecutado, PENDIENTE } from './ot-movimientos.js';

export const MOTIVO_MIN = 5;
const _txt = v => String(v ?? '').trim();

/** ¿Se puede ofrecer la reversion? Solo admin del modulo y OT ejecutada. */
export function puedeRevertir(ot, rolLotes){
  return rolLotes === 'admin' && !!ot && esEjecutado(ot);
}

export const motivoValido = m => _txt(m).length >= MOTIVO_MIN;

/** Que pasaria con los lotes: { plan, vuelven: [lote], sinDeshacer: [{lote, accion}] }. */
export function planReversion(datos, ot){
  const plan = planDeshacer(datos, ot);
  return {
    plan,
    vuelven: plan.items.filter(i => i.accion === 'volver').map(i => i.lote),
    sinDeshacer: plan.items.filter(i => i.accion !== 'volver').map(i => ({ lote: i.lote, accion: i.accion })),
  };
}

const _destinos = ot => [...(ot.lotes || []), ...(ot.lote_corte ? [ot.lote_corte] : []),
  ...((ot.achique && ot.achique.destinos) || []), ...extrasDeOT(ot).map(x => x.d)].filter(Boolean);

/** Vuelve la OT a pendiente. MUTA datos y ot. Devuelve { ok, error?, volvieron, sinDeshacer }. */
export function revertirOT(datos, ot, { motivo, autor, fecha }){
  if (!esEjecutado(ot)) return { ok: false, error: 'La OT no está ejecutada.', volvieron: 0, sinDeshacer: [] };
  if (!motivoValido(motivo)) return { ok: false, error: `El motivo tiene que tener al menos ${MOTIVO_MIN} caracteres.`, volvieron: 0, sinDeshacer: [] };
  const { plan, sinDeshacer } = planReversion(datos, ot);
  const volvieron = plan.aplicada ? aplicarDeshacer(datos, plan) : 0;
  const vuelven = new Set(plan.items.filter(i => i.accion === 'volver').map(i => i.lote));
  for (const d of _destinos(ot)){
    if (d.aplicado && vuelven.has(String(d.lote))) d.aplicado = null;
  }
  const ids = new Set(movIdsDeOT(ot));
  for (const m of datos.movimientos || []) if (ids.has(m.id)) m.estado = PENDIENTE;
  ot.estado = PENDIENTE;
  ot.reversion = { motivo: _txt(motivo), autor: _txt(autor), fecha: _txt(fecha) };
  return { ok: true, volvieron, sinDeshacer };
}
