/* ===== OT <-> Inventario de barriles (funciones puras) =====
 *
 * Una OT de Lotes NO trae numeros de barrica: dice cuantas ("17 barricas"),
 * no cuales. Los numeros salen de dos lugares:
 *   - los escaneos que el escaner anoto con el numero de la OT en el Mapa
 *     (GET /lotes/api/barriles?ot=): llenados -> LLENO con el lote del
 *     escaneo, vaciados -> VACIO;
 *   - las barricas merma que se cargan al confirmar (item.mermas_nuevas):
 *     MERMO con el lote y los litros que quedaron.
 * Una OT sin escaneos ni mermas no tiene cambios: solo toca tanques.
 *
 * El servidor (src/barriles/desde-ot.ts) aplica estos cambios al Inventario. */
'use strict';

import { codigoLote } from './mermas.js';

const txt = v => (v == null ? '' : String(v).trim());

/* escaneos: lo de st.mapa.escaneos_ot ([{tipo, lote, fecha, barriles:[{num,cap}]}]).
 * items: items de la propuesta que SE APLICAN (los "No tocar" o bloqueados no
 * van). lotesAplicados: Set de codigos de lote que se aplican; null = todos.
 * Devuelve [{num, estado, lote, litros?, fecha}], una por barrica (la ultima gana,
 * y una merma gana sobre el llenado de la misma barrica). */
export function cambiosBarricas(escaneos, items, lotesAplicados){
  const ok = lote => !lotesAplicados || lotesAplicados.has(codigoLote(lote));
  const por = new Map();
  for (const e of escaneos || []){
    if (!e || !ok(e.lote)) continue;
    const estado = e.tipo === 'llenado' ? 'LLENO' : e.tipo === 'vaciado' ? 'VACIO' : '';
    if (!estado) continue;
    for (const b of e.barriles || []){
      const num = txt(b && b.num);
      if (!num) continue;
      const c = { num, estado, fecha: txt(e.fecha) };
      if (estado === 'LLENO') c.lote = txt(e.lote);
      por.set(num, c);
    }
  }
  for (const it of items || []){
    for (const m of it.mermas_nuevas || []){
      const num = txt(m && m.barril);
      const lote = txt(m && m.lote);
      const litros = Number(m && m.litros);
      if (!num || !lote || !Number.isFinite(litros) || litros < 0) continue;
      const f = por.get(num);
      por.set(num, { num, estado: 'MERMO', lote, litros, fecha: (f && f.fecha) || '' });
    }
  }
  // Sin fecha vacia: el servidor la rechaza si no es YYYY-MM-DD.
  return [...por.values()].map(c => (c.fecha ? c : (({ fecha, ...r }) => r)(c)));
}

/* Lo que hay hoy en el Inventario de cada barrica de los cambios, contra lo que
 * quedara. actual: st.mapa.por_num ({num: fila|null}). */
export function compararConInventario(cambios, actual){
  return (cambios || []).map(c => {
    const hoy = actual ? actual[c.num] : undefined;
    const quedara = c.estado === 'VACIO' ? 'VACIO' : `${c.estado} · ${c.lote}`;
    if (hoy === undefined) return { ...c, hoy: null, quedara, estadoCmp: 'desconocido' };
    if (hoy === null) return { ...c, hoy: null, quedara, estadoCmp: 'inexistente' };
    const hoyTxt = txt(hoy.estado).toUpperCase() === 'VACIO' || !txt(hoy.estado)
      ? 'VACIO' : `${txt(hoy.estado).toUpperCase()} · ${txt(hoy.lote)}`;
    const igual = hoyTxt.toUpperCase() === quedara.toUpperCase()
      && (c.estado !== 'MERMO' || Number(hoy.litros) === Number(c.litros));
    return { ...c, hoy: hoyTxt, quedara, estadoCmp: igual ? 'igual' : 'cambia' };
  });
}

/* Resumen para el aviso de despues de guardar. r = respuesta del servidor. */
export function textoResultado(r){
  const a = (r.aplicadas || []).length, s = (r.sinCambio || []).length;
  const i = r.inexistentes || [], v = r.viejas || [];
  const partes = [`Inventario actualizado: ${a} ${a === 1 ? 'barrica' : 'barricas'}`];
  if (s) partes.push(`${s} ya estaban así`);
  if (i.length) partes.push(`no figuran en el Inventario: ${i.join(', ')}`);
  if (v.length) partes.push(`con un dato más nuevo, sin tocar: ${v.join(', ')}`);
  return partes.join(' · ');
}
