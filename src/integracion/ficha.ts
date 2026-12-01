/** Proyecciones de lectura. Identidad exacta: no unir por variedad, nombre o capacidad. */
export type Fila = Record<string, unknown>;
export const texto = (x: unknown) => x == null ? '' : String(x).trim();
export const filas = (x: unknown): Fila[] => Array.isArray(x) ? x.filter((r): r is Fila => !!r && typeof r === 'object' && !Array.isArray(r)) : [];
export const objeto = (x: unknown): Fila => x && typeof x === 'object' && !Array.isArray(x) ? x as Fila : {};
export function seleccionarLote(doc: Fila, lote: string) {
  const de = (k: string) => filas(doc[k]).filter(f => texto(f.lote) === lote);
  const analisis = de('analisis');
  const agregados = analisis.flatMap(a => {
    const c = objeto(a.correccion);
    const items: Fila[] = filas(a.agregados).map(g => ({ ...g, lote: a.lote, fecha: g.fecha ?? a.fecha_analisis }));
    if (c.mbk_a_agregar != null && c.mbk_a_agregar !== '') items.push({ ...c, lote: a.lote, producto: 'Corrección SO₂ (MBK)', cantidad: c.mbk_a_agregar, unidad: 'g', fecha: c.fecha ?? a.fecha_analisis });
    return items;
  });
  return { lotes: de('lotes'), analisis, agregados: [...agregados, ...de('agregados')], degustaciones: de('degustaciones'),
    movimientos: filas(doc.movimientos).filter(f => texto(f.lote) === lote || texto(f.lote_destino) === lote) };
}
export function seleccionarBarricas(doc: Fila, lote: string) {
  return filas(objeto(doc.estado).inventario).filter(f => texto(f.lote) === lote).map(f => ({
    num: f.num, lote: f.lote, estado: f.estado, litros: f.litros, cap: f.cap, fecha: f.fecha, marca: f.marca,
  }));
}
export function avisosIdentidad(a: Fila[], b: Fila[]): string[] {
  if (a.length > 1 || b.length > 1) return ['Más de una fila con el mismo código en una fuente: no consolidar automáticamente.'];
  if (a.length !== 1 || b.length !== 1) return [];
  return ['variedad','id_texto','lote_sistema','origen'].filter(k => texto(a[0][k]) && texto(b[0][k]) && texto(a[0][k]).toLowerCase() !== texto(b[0][k]).toLowerCase())
    .map(k => `Diferencia de ${k} entre Lotes y Prensas. Revisar antes de consolidar.`);
}
