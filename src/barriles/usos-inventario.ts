/** Mismo criterio que el inventario de Barriles: cuenta llenados con lote nuevo,
 * no correcciones ni mermas del mismo lote. El historial es un mínimo conocido. */
function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' ? v as Record<string, unknown> : {};
}
const texto = (v: unknown) => String(v ?? '').trim();
const estado = (v: unknown) => texto(v).toUpperCase().replace('VACÍO', 'VACIO');
function nuevoUso(antes: Record<string, unknown>, despues: Record<string, unknown>): boolean {
  const lote = texto(despues.lote).toUpperCase();
  return !!lote && estado(despues.estado) !== 'VACIO' && (estado(antes.estado) === 'VACIO' || texto(antes.lote).toUpperCase() !== lote);
}
export function historialUsos(ordenes: unknown): Map<string, number> {
  const cuenta = new Map<string, number>(), vistos = new Set<string>();
  for (const o of Array.isArray(ordenes) ? ordenes : []) {
    const orden = obj(o), cambios = obj(orden.aplicado).cambios;
    for (const c of Array.isArray(cambios) ? cambios : []) {
      const cambio = obj(c), antes = obj(cambio.antes), despues = obj(cambio.despues), num = texto(cambio.num);
      if (!num || !cambio.antes || !cambio.despues || !nuevoUso(antes, despues)) continue;
      const key = JSON.stringify([num, orden.id, despues.ts, despues.fecha, despues.lote]);
      if (vistos.has(key)) continue;
      vistos.add(key); cuenta.set(num, (cuenta.get(num) ?? 0) + 1);
    }
  }
  return cuenta;
}
export function registrarUso(fila: Record<string, unknown>, destino: { estado: string, lote: string }, fecha: string, historicos = 0): void {
  const nuevo = nuevoUso(fila, destino);
  const anterior = Math.max(historicos, texto(fila.lote) && estado(fila.estado) !== 'VACIO' ? 1 : 0);
  const guardado = fila.usosBarrica;
  const cuenta = typeof guardado === 'number' && Number.isInteger(guardado) && guardado >= 0 ? guardado : anterior;
  if (nuevo) { fila.usosBarrica = cuenta + 1; fila.inicioUso = fecha; }
  else if (guardado == null && anterior > 0) fila.usosBarrica = anterior;
  if (!destino.lote || estado(destino.estado) === 'VACIO') fila.inicioUso = '';
}
