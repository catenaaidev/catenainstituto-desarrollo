// El catálogo no carga ni copia datos: abre las vistas nativas con la sesión vigente.
export function inventarios(modulos = {}) {
  const items = [];
  if (modulos.barriles) items.push({ id:'barriles', area:'Inventario · Barricas', titulo:'Barricas y barriles', detalle:'Barricas, vasijas, tanques de 50 L, estado y lote asignado. Consulta, filtros y administración según tu rol.', href:modulos.barriles === 'admin' ? '/barriles/#inventario' : '/barriles/#consulta' });
  if (modulos.lotes) {
    items.push({ id:'tanques', area:'Lotes', titulo:'Tanques y vasijas fijas', detalle:'Contenido, litros, estado de cada vasija, recorridas, mediciones y OT de inventario.', href:'/lotes/#inventario-tanques' });
    items.push({ id:'padron', area:'Lotes · Maestro', titulo:'Padrón de vasijas fijas', detalle:'Capacidades reales, tipos de vasija, tablas de cubicación y altas o bajas del padrón.', href:'/lotes/#inventario-vasijas' });
  }
  if (modulos.barriles || modulos.lotes) items.push({ id:'qr', area:'Inventario · QR', titulo:'Imprimir QR de vasijas', detalle:'Elegí tanques y barricas y generá una hoja A4 de códigos QR. Al escanear uno se abre el tablero de esa vasija con la información al día.', href:'/inventario/imprimir-qr.html' });
  if (modulos.lotes) items.push({ id:'insumos', area:'Inventario · Insumos secos', titulo:'Insumos secos', detalle:'Stock de corchos, cápsulas, etiquetas, cajas y productos secos. Ingresos y egresos escaneando el código con el celular, y faltantes.', href:'/insumos/' });
  if (modulos.barriles) items.push({ id:'etiquetas', area:'Inventario · Etiquetas', titulo:'Etiquetas térmicas', detalle:'Diseñá etiquetas y mandalas a la impresora Datamax por la cola de impresión.', href:'/etiquetas/' });
  return items;
}
