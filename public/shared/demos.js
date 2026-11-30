/* ===== Recorridos guiados: los pasos de cada pantalla =====
 * Los usa shared/demo.js. Cada pantalla tiene una lista de recorridos; cada
 * paso resalta un elemento (`el`, selector CSS) y dice qué es y cómo se usa.
 *   ir:   '#hash'      cambia de pantalla (navegación pura, no guarda nada)
 *   clic: 'selector'   clic en una pestaña (solo navegación)
 * Un paso sin `el` es una pantalla de presentación (la burbuja va al centro).
 * Si el elemento no existe o está oculto (por ejemplo, por el rol de la
 * persona), el paso se salta solo.
 * El test test/demo.test.mjs verifica que cada selector exista en el HTML. */
(function (root) {
  'use strict';

  var DEF = {

    /* ---------------- Menú principal ---------------- */
    menu: [
      {
        id: 'menu', titulo: 'Menú principal', descripcion: 'Qué hay en la pantalla de inicio y cómo entrar a cada módulo.',
        pasos: [
          { titulo: 'Bienvenida', texto: 'Este es el menú principal de la plataforma. Desde acá entrás a todo lo que usás en la bodega. Te mostramos las partes en un minuto; no se cambia ni se guarda nada.' },
          { el: '#estado-alertas', titulo: 'Estado de hoy', texto: 'Un resumen de lo que necesita atención hoy: análisis vencidos, lotes fuera de rango y cosas pendientes. Tocá el título para mostrar u ocultar el detalle.' },
          { el: '#lista', titulo: 'Tus módulos', texto: 'Cada tarjeta es un módulo (Prensas, Lotes, Barriles, Vendimia, Órdenes de trabajo, Inventario). Solo ves los que te habilitó un administrador. Tocá una tarjeta para entrar.' },
          { el: '#ciw-ajustes-home', titulo: 'Configuración y cuenta', texto: 'El engranaje abre tus ajustes: criterios y alertas de cada módulo, cambio de contraseña y cerrar sesión.' },
          { el: '#quien', titulo: 'Tu usuario', texto: 'Acá figura con qué nombre estás trabajando. Cada cambio que guardes queda registrado a tu nombre.' },
        ],
      },
    ],

    /* ---------------- Prensas ---------------- */
    prensas: [
      {
        id: 'panel', titulo: 'Panel y navegación', descripcion: 'Las pantallas de Prensas y qué muestra el Panel.',
        pasos: [
          { el: '#tabs', titulo: 'Las pantallas', texto: 'Estas pestañas son las pantallas de Prensas. En "Más" están Agregados, Correcciones SO₂ y Cargar análisis.' },
          { ir: '#dashboard', el: '#selMes', titulo: 'Mes en curso', texto: 'Elegí el mes que querés mirar. El Panel, la Degustación y las alertas se calculan con este mes.' },
          { el: '.kpi.total', titulo: 'Los números del Panel', texto: 'Cada recuadro cuenta lotes: los llenos, los que están OK, los NO OK, los que no tienen análisis del mes y los próximos a vencer.' },
          { el: '#dashSolapas', titulo: 'Pendientes por solapa', texto: 'Cambiá de solapa para ver qué lotes están NO OK, vencidos, próximos a vencer o con agregados recientes.' },
          { el: '#btnGuardar', titulo: 'Guardar', texto: 'Se activa cuando tenés cambios sin guardar. Al lado, el estado te dice si todo está guardado o si hay algo pendiente.' },
        ],
      },
      {
        id: 'cargar-analisis', titulo: 'Cargar análisis', descripcion: 'Pegar los datos del laboratorio, revisarlos y subirlos.',
        pasos: [
          { ir: '#cargar', el: '#pasosCarga', titulo: 'Tres pasos', texto: 'Cargar un análisis tiene tres pasos: pegar los datos del laboratorio, revisarlos y cargarlos al historial.' },
          { el: '#pasteArea', titulo: '1. Pegar', texto: 'Copiá las filas desde Excel (Ctrl+C) y pegalas acá con Ctrl+V. También podés elegir un archivo CSV.' },
          { el: '#btnAnalizar', titulo: 'Analizar', texto: 'Cruza lo que pegaste con el maestro de Lotes. Todavía no se guarda nada: primero lo revisás.' },
          { el: '#tPreview', titulo: '2. Revisar', texto: 'Acá aparece lo que se va a cargar. Los lotes que no existen se descartan y te avisamos cuáles.' },
          { el: '#btnConfirmarCarga', titulo: '3. Cargar al historial', texto: 'Recién cuando apretás este botón los análisis pasan al historial.' },
        ],
      },
      {
        id: 'degustacion', titulo: 'Degustación', descripcion: 'Registrar el estado sensorial mensual de cada lote.',
        pasos: [
          { ir: '#degustacion', el: '#selMesDeg', titulo: 'Mes de la degustación', texto: 'La degustación se registra por mes. Elegí el mes y la fecha en que degustaste.' },
          { el: '#buscaDeg', titulo: 'Buscar un lote', texto: 'Escribí el número de lote o el ID de origen para encontrarlo rápido en la lista.' },
          { el: '#cntDeg', titulo: 'Cuántos lotes', texto: 'Te dice cuántos lotes se están mostrando con los filtros que tenés puestos.' },
          { el: '#btnCintaRoja', titulo: 'Cinta roja', texto: 'Si una barrica no pasa la degustación, desde acá escaneás su código para marcarla con cinta roja en el Inventario de barricas.' },
        ],
      },
      {
        id: 'so2', titulo: 'Correcciones de SO₂', descripcion: 'La dosis propuesta por lote y cómo armar la orden de trabajo.',
        pasos: [
          { ir: '#so2', el: '#v-so2 details.info', titulo: 'Cómo se calcula', texto: 'Abrí "Cómo funciona" para ver la regla: se busca el SO₂ libre que da el SO₂ molecular objetivo según el pH del último análisis, sin pasar nunca el techo.' },
          { el: '#so2SoloCorregir', titulo: 'Solo los que hay que corregir', texto: 'Tildado muestra únicamente los lotes que necesitan SO₂. Destildalo para ver todos.' },
          { el: '#tSo2', titulo: 'La tabla de dosis', texto: 'Cada fila es un lote con su último análisis y la dosis propuesta. Elegí los lotes que querés corregir.' },
          { el: '#btnSo2Orden', titulo: 'Armar la orden', texto: 'Con los lotes elegidos arma una orden de trabajo para que la bodega la ejecute. Antes de emitirla podés revisarla.' },
        ],
      },
      {
        id: 'config', titulo: 'Configuración de criterios', descripcion: 'Los criterios de cada alerta.',
        pasos: [
          { ir: '#config', el: '#v-config .pg-head', titulo: 'Criterios y alertas', texto: 'Acá se definen los valores con los que se marca un lote como OK, NO OK o vencido. Son los mismos para todos los lotes y también los usa el reporte.' },
          { el: '#cfgCriterios', titulo: 'Un recuadro por alerta', texto: 'Cambiá un valor y toda la app se recalcula en el momento. Queda firme para todos cuando guardás. Si dejás un campo vacío, vuelve al valor por defecto.' },
          { el: '#cfgSo2', titulo: 'Corrección de SO₂', texto: 'Los valores que usa el cálculo de dosis de SO₂, incluido el techo.' },
        ],
      },
    ],

    /* ---------------- Lotes ---------------- */
    lotes: [
      {
        id: 'lotes', titulo: 'Panel y lista de lotes', descripcion: 'Moverte entre pantallas y encontrar un lote.',
        pasos: [
          { el: '#tabs', titulo: 'Las pantallas', texto: 'Lotes, Análisis y Agenda están a la vista. En "Más" encontrás Tablero, Cruce con barriles, Trazabilidad y Registro de agregados.' },
          { el: '#buscarLote', titulo: 'Ir a un lote', texto: 'Escribí un número de lote y entrá directo a su ficha, desde cualquier pantalla.' },
          { ir: '#tablero', el: '#tab-tablero', titulo: 'Tablero', texto: 'El resumen del estado de los lotes: análisis hechos y faltantes, vencidos, SO₂ y alertas.' },
          { ir: '#lotes', el: '#buscaLotes', titulo: 'Lista de lotes', texto: 'Todos los lotes con su etapa, litros y variedad. Buscá por número.' },
          { el: '#fltLlenado', titulo: 'Filtro de llenado', texto: 'Elegí si ver los lotes llenos, los vacíos o todos. En cada columna, el embudo ▾ filtra como en Excel.' },
          { el: '#btnAddLote', titulo: 'Agregar un lote', texto: 'Crea un lote nuevo. Se guarda recién cuando completás los datos.' },
        ],
      },
      {
        id: 'analisis', titulo: 'Análisis y carga individual', descripcion: 'Consultar análisis y cargar uno nuevo.',
        pasos: [
          { ir: '#analisis', el: '#analisisSub', titulo: 'Consultar o cargar', texto: 'Con estos dos botones pasás de consultar los análisis ya cargados a cargar uno nuevo.' },
          { el: '#tab-analisis', titulo: 'Consultar análisis', texto: 'Una fila por análisis, con el veredicto de cada uno. Podés buscar, filtrar por columna y abrir el lote desde el número.' },
          { ir: '#cargar', el: '#cargarTexto', titulo: 'Pegar datos', texto: 'Pegá acá las filas copiadas desde Excel. Se aceptan números con coma decimal (por ejemplo 3,22).' },
          { el: '#cargarCols', titulo: 'Orden de las columnas', texto: 'Las columnas tienen que ir en este orden, el mismo de la planilla del laboratorio.' },
          { el: '#cargarPreview', titulo: 'Revisar antes de cargar', texto: 'Mirá la vista previa: las filas con problemas se marcan y no se cargan.' },
          { el: '#btnAgregarAnalisis', titulo: 'Agregar al historial', texto: 'Recién con este botón se guardan los análisis.' },
        ],
      },
      {
        id: 'movimientos-ot', titulo: 'Movimientos y órdenes de trabajo', descripcion: 'Registrar trasiegos y corregir con órdenes.',
        pasos: [
          { ir: '#movimientos', el: '#tab-movimientos', titulo: 'Movimientos', texto: 'El registro de lo que se movió entre vasijas. Las órdenes de trabajo se confirman acá o desde Órdenes de trabajo.' },
          { ir: '#so2', el: '#corrSub', titulo: 'Correcciones', texto: 'Cambiá entre el registro de corrección de SO₂ y otros agregados.' },
          { el: '#tab-so2', titulo: 'Corrección de SO₂', texto: 'Para cada lote se propone la dosis según su último análisis y se puede armar la orden de trabajo.' },
          { el: '#modoOrdenes', titulo: 'Confirmar una orden', texto: 'Cuando abrís una orden desde Órdenes de trabajo, esta franja te lo dice. Revisá lo que dice la orden, completá lo que realmente se hizo y recién ahí confirmá.' },
        ],
      },
      {
        id: 'registro-linaje', titulo: 'Registro de agregados y linaje', descripcion: 'Qué se le agregó a cada lote y de dónde viene.',
        pasos: [
          { ir: '#registro-agregados', el: '#tab-registro-agregados', titulo: 'Registro de agregados', texto: 'Todo lo que se agregó a los lotes (SO₂, ácidos, clarificantes), con fecha, cantidad y quién lo cargó.' },
          { ir: '#linaje', el: '#tab-linaje', titulo: 'Trazabilidad (linaje)', texto: 'De qué lotes viene un lote y a cuáles dio origen después de trasiegos y mezclas.' },
          { el: '#buscarLote', titulo: 'Buscar el lote', texto: 'Escribí el número del lote para ver su ficha completa.' },
        ],
      },
      {
        id: 'config', titulo: 'Configuración y techo de SO₂', descripcion: 'Criterios por variedad y proyecto.',
        pasos: [
          { ir: '#config', el: '#btnAgregarVariedad', titulo: 'Agregar variedad o proyecto', texto: 'Podés definir criterios propios para una variedad o un proyecto. Solo pisan los campos que completes.' },
          { el: '#tConfig', titulo: 'Criterios por variedad', texto: 'La fila "General" vale para todos los lotes. Cada variedad solo cambia lo que tenga cargado; lo vacío hereda. Se guarda solo a los pocos segundos.' },
          { el: '#ciwTechoSo2Nota', titulo: 'Techo de SO₂', texto: 'Es el máximo de SO₂ libre que se propone en una corrección. Arranca en 40 ppm y se puede bajar por variedad o proyecto, pero no subir.' },
        ],
      },
    ],

    /* ---------------- Barriles ---------------- */
    barriles: [
      {
        id: 'escaner', titulo: 'Escáner: llenar y vaciar', descripcion: 'Anotar qué barricas se llenan o se vacían.',
        pasos: [
          { ir: '#escaner', el: '#panel-escaner', titulo: 'Llenado y vaciado', texto: 'Esta pantalla sirve para anotar qué barricas vaciás o llenás. Cada orden queda guardada con su número de OT.' },
          { el: '#escOT', titulo: 'N° de OT', texto: 'Escribí el número de la orden de trabajo. El lote y la fecha se completan solos.' },
          { el: '#escInput', titulo: 'Escanear', texto: 'Con el cursor acá, leé el código de cada barrica con la pistola. También podés usar la cámara del celular.' },
          { el: '#escBtnGuardar', titulo: 'Guardar la orden', texto: 'Guarda la orden y te dice cuántas barricas cargaste. Antes podés deshacer la última.' },
          { el: '#cintaCaja', titulo: 'Cinta roja', texto: 'Cada barrica que escaneás acá queda marcada al instante con cinta roja (motivo Degustación). No hace falta guardar.' },
          { el: '#escCajaHistorial', titulo: 'Historial', texto: 'Las órdenes ya cargadas. Podés buscar, ver una orden, copiar los números o exportar a Excel.' },
        ],
      },
      {
        id: 'inventario', titulo: 'Inventario con filtros', descripcion: 'La lista completa de barricas, vasijas y tanques.',
        pasos: [
          { ir: '#inventario', el: '.tarjeta-asociar', titulo: 'Asociar vasija con lote', texto: 'Leé la vasija y después el rótulo del lote, en cadena. La vasija queda LLENA con ese lote.' },
          { el: '#invTipo', titulo: 'Tipo de vasija', texto: 'Mostrá solo barricas, solo vasijas o solo tanques.' },
          { el: '#filtroInv', titulo: 'Buscar', texto: 'Escribí un número, lote o marca para filtrar la lista.' },
          { el: '#soloRevisar', titulo: 'Solo para revisar', texto: 'Muestra las vasijas con aviso REVISAR: por ejemplo, cuando una orden llena una que figuraba llena con otro lote.' },
          { el: '#soloCinta', titulo: 'Solo cinta roja', texto: 'Muestra solo las barricas marcadas con cinta roja.' },
          { el: '#tablaPreview', titulo: 'La lista', texto: 'Tocá el título de una columna para ordenar. Doble clic en Estado, Marca, Lote o Cosecha para corregirla a mano (Enter guarda, Escape cancela).' },
        ],
      },
      {
        id: 'mapa', titulo: 'Mapa de la bodega', descripcion: 'Ubicar barricas y tanques en el mapa.',
        pasos: [
          { ir: '#mapa', el: '#mapaTipoSel', titulo: 'Barriles o tanques', texto: 'Cambiá entre el mapa de las barricas y el de los tanques.' },
          { el: '#buscarMapa', titulo: 'Buscar en el mapa', texto: 'Escribí uno o varios lotes o números (separados con coma) y se resaltan en el mapa.' },
          { el: '#contenedorMapas', titulo: 'El mapa', texto: 'Cada cuadrito es una posición: el número grande es la barrica y abajo va el lote, cada uno con su color. Tocá una barrica para ver su ficha.' },
          { el: '#detLeyenda', titulo: 'Lotes en existencia', texto: 'Abrí la leyenda para ver qué lote corresponde a cada color.' },
          { el: '#btnModoLibre2d', titulo: 'Cargar tocando', texto: 'Tocá una posición del mapa y leé la barrica con la pistola o la cámara para ubicarla ahí.' },
        ],
      },
      {
        id: 'qr', titulo: 'Rótulos y QR', descripcion: 'Imprimir rótulos y conectar el celular.',
        pasos: [
          { ir: '#rotulos', el: '#rotLote', titulo: 'Rótulos', texto: 'Elegí el lote y la cantidad de rótulos que necesitás.' },
          { el: '#rotImprimir', titulo: 'Imprimir', texto: 'Arma las hojas de rótulos con su código QR para pegar en las barricas.' },
          { ir: '#celular', el: '#tarjetaQR', titulo: 'Usar el celular', texto: 'Escaneá este QR con el celular para abrir la app y cargar con su cámara. Tiene que estar en la misma red.' },
        ],
      },
    ],

    /* ---------------- Inventario (portada) ---------------- */
    inventario: [
      {
        id: 'inventario', titulo: 'Inventarios', descripcion: 'Dónde está cada inventario.',
        pasos: [
          { el: '#inventarios', titulo: 'Un solo lugar', texto: 'Cada tarjeta lleva a un inventario distinto (barricas, tanques y vasijas fijas, insumos). Cada uno mantiene sus propios datos y permisos.' },
          { el: '.note', titulo: 'El padrón', texto: 'El padrón define cuáles son las vasijas. No es otro inventario de existencias: solo dice qué vasijas existen.' },
        ],
      },
    ],

    /* ---------------- Vendimia ---------------- */
    vendimia: [
      {
        id: 'lotes', titulo: 'Lotes de vendimia', descripcion: 'Precargar un lote y moverte por sus planillas.',
        pasos: [
          { el: '#nuevo-ingreso', titulo: 'Precargar un lote', texto: 'Cuando llega uva nueva, empezá por acá: cargás solo la Información ID. Pesos, bins, vasijas y análisis se completan después en las planillas.' },
          { el: '#mis-ordenes-btn', titulo: 'Órdenes pendientes', texto: 'Las órdenes de trabajo que tenés para hacer. Se completan desde acá.' },
          { el: '.v6-filtros-box', titulo: 'Filtros del historial', texto: 'Filtrá los lotes por año, estado y otros datos. Tocá el título para abrir los filtros.' },
          { el: '#lista-ingresos', titulo: 'La lista de lotes', texto: 'Cada tarjeta es un lote. Tocá una para abrir su panel.' },
          { el: '#lote-cabecera', titulo: 'Panel del lote', texto: 'Arriba ves la ficha del lote y su estado. "Todos los lotes" te devuelve a la lista.' },
          { el: '#circuito', titulo: 'El circuito', texto: 'Los pasos por los que va pasando el lote, del ingreso a la bodega al final del proceso.' },
          { el: '#seguimiento', titulo: 'Seguimiento', texto: 'Qué se hizo y qué falta en el lote.' },
          { el: '.books', titulo: 'Planillas del lote', texto: 'Cada planilla es una hoja de trabajo del lote. Elegí una para abrirla y editarla; se guarda sola.' },
        ],
      },
    ],

    /* ---------------- Insumos ---------------- */
    insumos: [
      {
        id: 'insumos', titulo: 'Insumos secos', descripcion: 'Stock, escaneo y faltantes.',
        pasos: [
          { el: '#tabs', titulo: 'Las vistas', texto: 'Escanear, Stock, Faltantes y Movimientos. El stock sale de los movimientos que se cargan.' },
          { clic: '#tabs button[data-vista="stock"]', el: '#v-stock', titulo: 'Stock (catálogo)', texto: 'Todos los insumos con lo que hay hoy: corchos, cápsulas, etiquetas, cajas y productos secos.' },
          { clic: '#tabs button[data-vista="escanear"]', el: '#v-escanear', titulo: 'Escanear', texto: 'Leé el código de un insumo para registrar una entrada o una salida sin tipear.' },
          { clic: '#tabs button[data-vista="faltantes"]', el: '#v-faltantes', titulo: 'Faltantes', texto: 'Los insumos que están por debajo del mínimo. El número de la pestaña te avisa cuántos son.' },
          { clic: '#tabs button[data-vista="movimientos"]', el: '#v-movimientos', titulo: 'Movimientos', texto: 'El historial de entradas, salidas y ajustes. Para corregir el stock se carga un ajuste con su motivo.' },
        ],
      },
    ],

    /* ---------------- Etiquetas ---------------- */
    etiquetas: [
      {
        id: 'etiquetas', titulo: 'Etiquetas térmicas', descripcion: 'Armar una plantilla e imprimirla.',
        pasos: [
          { el: '#nueva', titulo: 'Plantillas', texto: 'Arriba van tus plantillas guardadas. "Nueva plantilla" empieza una desde cero.' },
          { el: '#nombre', titulo: 'Tamaño de la etiqueta', texto: 'Poné el nombre y el tamaño en milímetros. El zoom solo cambia cómo la ves en pantalla.' },
          { el: '[data-add="texto"]', titulo: 'Agregar elementos', texto: 'Sumá texto, códigos de barras, códigos QR, líneas o cajas.' },
          { el: '#lienzo', titulo: 'El lienzo', texto: 'Tocá un elemento para elegirlo y arrastralo hasta donde lo quieras. La vista previa es aproximada.' },
          { el: '#props', titulo: 'Propiedades', texto: 'Con un elemento elegido, acá cambiás su contenido, posición y tamaño.' },
          { el: '#guardar', titulo: 'Guardar plantilla', texto: 'Guarda la plantilla para usarla después.' },
          { el: '#imprimir', titulo: 'Imprimir', texto: 'Completás los campos, elegís las copias y la impresora y mandás a la cola. Probá siempre con una etiqueta de prueba.' },
          { el: '#cfgImpr', titulo: 'Impresora', texto: 'Acá cargás los datos de la impresora (IP, puerto y resolución). Normalmente lo hace un administrador una sola vez.' },
        ],
      },
    ],

    /* ---------------- Órdenes de trabajo ----------------
     * Pasos definidos; el enganche (cargar demo.js / demos.js en la pantalla
     * de Órdenes) queda pendiente. Selectores sin verificar contra el HTML. */
    ordenes: [
      {
        id: 'ordenes', titulo: 'Órdenes de trabajo', descripcion: 'Crear, seguir y confirmar órdenes.',
        pasos: [
          { titulo: 'Órdenes de trabajo', texto: 'Acá se crean las órdenes para la bodega y se sigue su estado, desde que se emiten hasta que se confirman.' },
          { el: 'a[href*="v=nueva"], [data-v="nueva"]', titulo: 'Nueva orden', texto: 'Elegí el tipo de trabajo y completá los lotes y las cantidades.', dinamico: true },
          { el: 'a[href*="v=pendientes"], [data-v="pendientes"]', titulo: 'Pendientes', texto: 'Las órdenes emitidas que todavía no se confirmaron.', dinamico: true },
          { el: 'a[href*="v=historial"], [data-v="historial"]', titulo: 'Historial', texto: 'Todas las órdenes ya cerradas.', dinamico: true },
          { el: 'a[href*="v=guia"], [data-v="guia"]', titulo: 'Guía de trabajos', texto: 'La guía para imprimir con el número de la carpeta.', dinamico: true },
        ],
      },
    ],
  };

  root.CIWDemosDef = DEF;
  if (typeof module !== 'undefined' && module.exports) module.exports = DEF;
})(typeof globalThis !== 'undefined' ? globalThis : window);
