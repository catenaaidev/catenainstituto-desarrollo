/* ===== Órdenes de trabajo — definición de las OT "otras" (puro) =====
 * Fraccionamientos y filtrado. Los campos y columnas salen de los Excel
 * originales de la carpeta "Otras OT":
 *   0873 Fraccionamiento            → fraccionamiento
 *   0833 Corte + Fraccionamiento    → fraccionamiento-ensayos
 *        Ensayos
 *   0780 Fraccionamiento Muestras   → fraccionamiento-muestras
 * Filtrado no tiene Excel: es un formulario PROVISORIO (provisorio: true) que
 * se marca como tal en la pantalla y en la hoja impresa.
 *
 * El servidor guarda { campos: {clave: texto}, tablas: {clave: [fila]} } sin
 * saber qué columnas hay (src/ordenes/otras.ts); un test vigila que los ids de
 * acá y los de TIPOS_OTRAS coincidan. */
'use strict';

const PASOS_FRACC = [
  'Lavar la línea de fraccionamiento Della Toffola CIW según el protocolo de lavado (adjunto).',
  'Sanitizar el tren de filtrado con cartuchos.',
  'Sanitizar el tren de filtrado de placas de fraccionamiento CIW; enjuagar los filtros de placas y armar en carcasa.',
  'Sanitizar bombas, pico de vaciado y visores; colocar visor con membrana a la entrada de la bomba.',
  'Ajustar las abrazaderas de las cañerías.',
  'Buscar la cápsula de nitrógeno y sanitizarla; conectar el tanque de nitrógeno y argón.',
  'Fraccionar los lotes de la tabla.',
  'Muestreo microbiológico en bolsa estéril, uno de cada lote.',
  'Colocar el sticker con toda la información del ID.',
  'Guardar en cajas identificadas con la cantidad de botellas.',
  'Registrar los datos de botella en la Planilla de Laboratorio de Fraccionamiento.',
];

const COLS_FRACC = [
  { k: 'lote', label: 'CIW lote', tipo: 'texto' }, { k: 'vasija', label: 'Vasija', tipo: 'texto' },
  { k: 'cantidad', label: 'Cantidad', tipo: 'texto' }, { k: 'id', label: 'ID', tipo: 'texto' },
  { k: 'botellas', label: 'Botellas', tipo: 'num' }, { k: 'ml', label: 'x ml', tipo: 'num' },
  { k: 'check', label: 'Check', tipo: 'check' },
];

export const DEFINICIONES = [
  {
    id: 'fraccionamiento', nombre: 'Fraccionamiento general', excel: '0873 Fraccionamiento',
    desc: 'Lavado de la línea, filtrado y fraccionado de lotes en botellas.',
    sinonimos: ['fraccionamiento', 'fraccionar', 'botellas', 'embotellado', 'linea', 'della toffola'],
    tituloHoja: 'FRACCIONAMIENTO',
    campos: [
      { k: 'titulo', label: 'Título de la orden', tipo: 'texto', defecto: 'FRACCIONAMIENTO' },
      { k: 'linea', label: 'Línea de fraccionamiento', tipo: 'texto', defecto: 'Della Toffola CIW' },
      { k: 'cartucho', label: 'Cartucho', tipo: 'texto', defecto: '0,45 um' },
      { k: 'placas', label: 'Placas de filtrado', tipo: 'texto', defecto: 'EE' },
      { k: 'instrucciones', label: 'Instrucciones adicionales', tipo: 'area' },
      { k: 'recibio', label: 'Recibió', tipo: 'texto' },
    ],
    tablas: [{ k: 'lotes', titulo: 'Fraccionar los siguientes lotes', cols: COLS_FRACC }],
    pasos: PASOS_FRACC,
  },
  {
    id: 'fraccionamiento-ensayos', nombre: 'Corte + fraccionamiento de ensayos', excel: '0833 Corte + Fraccionamiento Ensayos',
    desc: 'Trasiego y corte de ensayos, agregados y fraccionado de las parcelas.',
    sinonimos: ['ensayos', 'corte', 'fraccionamiento', 'parcelas', 'trasiego', 'filtrado', 'speed tasting'],
    tituloHoja: 'CORTE DE ENSAYOS',
    campos: [
      { k: 'titulo', label: 'Título de la orden', tipo: 'texto', defecto: 'CORTE DE ENSAYOS' },
      { k: 'lote_corte', label: 'Lote del corte', tipo: 'texto' },
      { k: 'rotulo', label: 'Rótulo de la vasija (ID)', tipo: 'texto' },
      { k: 'instrucciones', label: 'Instrucciones adicionales', tipo: 'area' },
      { k: 'recibio', label: 'Recibió', tipo: 'texto' },
    ],
    tablas: [
      { k: 'trasiego', titulo: 'Trasiego (separando de las borras)', cols: [
        { k: 'lote', label: 'CIW lote', tipo: 'texto' }, { k: 'vasija', label: 'Vasija', tipo: 'texto' },
        { k: 'litros', label: 'Litros', tipo: 'num' }, { k: 'destino', label: 'Destino', tipo: 'texto' },
        { k: 'medida_final', label: 'Medida final', tipo: 'texto' }, { k: 'check', label: 'Check', tipo: 'check' }] },
      { k: 'agregados', titulo: 'Agregados (de ser necesario)', cols: [
        { k: 'lote', label: 'CIW lote', tipo: 'texto' }, { k: 'vasija', label: 'Vasija', tipo: 'texto' },
        { k: 'ml', label: 'Mililitros', tipo: 'num' }, { k: 'agregado', label: 'Agregado', tipo: 'texto' },
        { k: 'lote_sol', label: 'Lote / densidad sol.', tipo: 'texto' }, { k: 'check', label: 'Check', tipo: 'check' }] },
      { k: 'destinos', titulo: 'Reubicar el corte', cols: [
        { k: 'lote', label: 'CIW lote', tipo: 'texto' }, { k: 'vasija', label: 'Vasija', tipo: 'texto' },
        { k: 'litros_est', label: 'Litros estimados', tipo: 'num' }, { k: 'destino', label: 'Destino', tipo: 'texto' },
        { k: 'litros_reales', label: 'Litros reales', tipo: 'texto' }, { k: 'check', label: 'Check', tipo: 'check' }] },
      { k: 'fraccionar', titulo: 'Filtración y fraccionamiento', cols: COLS_FRACC },
    ],
    pasos: [
      'Sanitizar bomba, cañerías, picos de llenado, visor T y cápsula de gas.',
      'Sanitizar la vasija a utilizar y completar el registro de lavado.',
      'El técnico tiene que degustar.',
      'Trasegar separando de las borras, con nitrógeno o argón, en la cantidad indicada.',
      'Rotular la vasija con el ID.',
      'Tomar muestra en tubo falcon + bote x 120 ml y llevar al laboratorio CIW.',
      'Lavar y desinfectar las vasijas vaciadas según protocolo.',
      'Homogeneizar y llevar muestra a laboratorio para chequeo (SO2 libre final).',
      'Escanear y registrar las vasijas llenadas y vaciadas en la planilla del escáner.',
    ],
  },
  {
    id: 'fraccionamiento-muestras', nombre: 'Fraccionamiento de muestras', excel: '0780 OT Fraccionamiento Muestras',
    desc: 'Sacar muestras por lote y fraccionarlas en botellas para degustación.',
    sinonimos: ['muestras', 'fraccionamiento', 'degustacion', 'botellas', 'francia', 'gota'],
    tituloHoja: 'MUESTRAS',
    campos: [
      { k: 'titulo', label: 'Título de la orden', tipo: 'texto', defecto: 'MUESTRAS VINO GOTA CIW' },
      { k: 'proyecto', label: 'Proyecto', tipo: 'texto' },
      { k: 'instrucciones', label: 'Instrucciones adicionales', tipo: 'area' },
      { k: 'recibio', label: 'Recibió', tipo: 'texto' },
    ],
    tablas: [
      { k: 'muestras', titulo: 'Sacar muestras según el protocolo de muestreo', cols: [
        { k: 'lote', label: 'Lote', tipo: 'texto' }, { k: 'vasija', label: 'Vasija', tipo: 'texto' },
        { k: 'botella', label: 'Botella de muestra a sacar', tipo: 'texto' },
        { k: 'falcon', label: 'Falcon para análisis completo', tipo: 'texto' }, { k: 'check', label: 'Check', tipo: 'check' }] },
      { k: 'fraccionar', titulo: 'Fraccionar los siguientes lotes', cols: [
        { k: 'lote', label: 'CIW lote', tipo: 'texto' }, { k: 'variedad', label: 'Variedad', tipo: 'texto' },
        { k: 'detalle', label: 'Detalle', tipo: 'texto' }, { k: 'alcohol', label: 'Alcohol % v/v', tipo: 'num' },
        { k: 'botellas', label: 'Botellas 750 mL', tipo: 'texto' }, { k: 'check', label: 'Check', tipo: 'check' }] },
    ],
    pasos: [
      'Decolorar y desinfectar todos los elementos a utilizar.',
      'Conectar el tanque de nitrógeno y argón.',
      'Sacar las muestras según el protocolo de muestreo adjunto, paso a paso.',
      'Fraccionar los lotes de la tabla.',
      'Agregar la etiqueta correspondiente, guardar en caja y dejar en entrepiso.',
    ],
  },
  {
    id: 'filtrado', nombre: 'Filtrado', excel: '', provisorio: true,
    desc: 'Filtrar un lote de una vasija a otra. Formulario provisorio, sin planilla original.',
    sinonimos: ['filtrado', 'filtrar', 'filtracion', 'placas', 'cartucho', 'membrana'],
    tituloHoja: 'FILTRADO',
    campos: [
      { k: 'lote', label: 'Lote', tipo: 'texto' },
      { k: 'vasija_origen', label: 'Vasija de origen', tipo: 'texto' },
      { k: 'vasija_destino', label: 'Vasija de destino', tipo: 'texto' },
      { k: 'tipo_filtro', label: 'Tipo de filtro', tipo: 'opciones', opciones: ['Placas', 'Cartucho 0,45 um', 'Tierras', 'Membrana', 'Otro'], defecto: 'Placas' },
      { k: 'litros', label: 'Litros', tipo: 'num' },
      { k: 'responsable', label: 'Responsable', tipo: 'texto' },
      { k: 'instrucciones', label: 'Instrucciones', tipo: 'area' },
    ],
    tablas: [],
    pasos: [],
  },
  {
    id: 'traslado-recepcion', nombre: 'Traslado · recibir', excel: '', provisorio: true,
    desc: 'Registrar recepción de vino de otra bodega. No modifica el stock automáticamente.',
    sinonimos: ['traslado', 'recepcion', 'recibir', 'entrada', 'otra bodega'],
    tituloHoja: 'TRASLADO — RECEPCIÓN',
    campos: [
      { k: 'bodega_origen', label: 'Bodega de origen', tipo: 'texto' },
      { k: 'bodega_destino', label: 'Bodega receptora', tipo: 'texto' },
      { k: 'remito', label: 'Remito / OT de envío', tipo: 'texto' },
      { k: 'transporte', label: 'Camión / patente', tipo: 'texto' },
      { k: 'recibio', label: 'Recibió', tipo: 'texto' },
      { k: 'instrucciones', label: 'Observaciones e instrucciones', tipo: 'area' },
    ],
    tablas: [{ k: 'recepcion', titulo: 'Lotes y vasijas recibidos', cols: [
      { k: 'lote', label: 'Lote CIW', tipo: 'texto' },
      { k: 'id_texto', label: 'ID', tipo: 'texto' },
      { k: 'cisterna', label: 'Cisterna / origen', tipo: 'texto' },
      { k: 'vasija', label: 'Vasija receptora', tipo: 'texto' },
      { k: 'previstos', label: 'Litros previstos', tipo: 'num' },
      { k: 'recibidos', label: 'Litros recibidos', tipo: 'num' },
      { k: 'observacion', label: 'Observaciones', tipo: 'texto' },
    ] }],
    pasos: [],
  },
];

export const defDeTipo = id => DEFINICIONES.find(d => d.id === id) || null;
export const IDS_OTRAS = DEFINICIONES.map(d => d.id);
const DIGITOS = /^\d{4}$/;
export const numeroValido = n => DIGITOS.test(String(n || ''));

/** Los datos de una orden nueva: cada campo con su valor por defecto, tablas vacías. */
export function datosNuevos(def){
  const campos = {};
  for (const c of def.campos) campos[c.k] = c.defecto || '';
  const tablas = {};
  for (const t of def.tablas) tablas[t.k] = [];
  return { campos, tablas };
}

export const filaVacia = tabla => Object.fromEntries(tabla.cols.map(c => [c.k, '']));

/** Completa lo que falte (una orden vieja sin un campo nuevo) para que el formulario no se rompa. */
export function completarDatos(def, datos){
  const base = datosNuevos(def);
  const campos = { ...base.campos, ...((datos && datos.campos) || {}) };
  const tablas = {};
  for (const t of def.tablas) tablas[t.k] = Array.isArray(datos?.tablas?.[t.k]) ? datos.tablas[t.k].map(f => ({ ...filaVacia(t), ...f })) : [];
  return { campos, tablas };
}

/** Saca las filas totalmente vacías antes de guardar (no cuentan el check). */
export function limpiarTablas(def, datos){
  const tablas = {};
  for (const t of def.tablas){
    tablas[t.k] = (datos.tablas[t.k] || []).filter(f => t.cols.some(c => c.tipo !== 'check' && String(f[c.k] ?? '').trim() !== ''));
  }
  return { campos: datos.campos, tablas };
}

/** Texto para el buscador de Nueva orden. */
export const textoBusqueda = d => [d.nombre, d.desc, d.excel, ...d.sinonimos].join(' ');
