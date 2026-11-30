/* ===== Lotes CIW — que botones lleva cada orden de trabajo (puro) =====
 *
 * Regla del equipo: toda OT que NO esta ejecutada tiene Editar y Eliminar; una
 * ejecutada es solo lectura (se deshace desde Movimientos -> Historial).
 *
 * Eliminar segun el tipo:
 *   - OT de movimientos pendiente y muestras: se BORRA (eliminarOT); si ya
 *     cambio lotes (aplicada) no se ofrece, se deshace desde el Historial.
 *   - Orden de correccion y hojas de papel (agregados, muestras, micro,
 *     Prensas): el boton dice "Eliminar" pero la accion ANULA (queda en
 *     Ordenes de trabajo -> Historial con quien y cuando): borrarla del todo
 *     rompe la trazabilidad (el PDF ya esta en la carpeta con ese numero).
 */
'use strict';

/** OT de movimientos / muestras (lista de Emitir OT). */
export function accionesOT({ ejecutada = false, sinMovimientos = false, aplicada = false } = {}){
  return {
    editar: !ejecutada,
    eliminar: !ejecutada && (!!sinMovimientos || !aplicada),
  };
}

/** Orden de correccion u hoja guardada (ordenes_correccion / ordenes_hojas). */
export function accionesOrden(estado, { puedeEditar = true } = {}){
  const pendiente = String(estado ?? '') === 'pendiente';
  return { editar: pendiente && !!puedeEditar, eliminar: pendiente && !!puedeEditar };
}
