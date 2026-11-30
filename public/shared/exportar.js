/**
 * Exportación a Excel en el navegador — reemplaza a `openpyxl` del servidor.
 *
 * Todo .xlsx sale como TABLA de Excel (autofiltro en los títulos, encabezado
 * fijo, ancho de columnas a medida y estilo de tabla con franjas). Para eso se
 * usa ExcelJS (shared/exceljs.min.js, se carga recién al exportar); si no
 * cargara, se cae a SheetJS (xlsx.full.min.js) con autofiltro y anchos pero
 * sin estilo de tabla.
 *
 * Tres puertas:
 *  - CIW_EXPORTAR_ASISTENTE(modulo, datos)  → diálogo para elegir qué exportar
 *    (hojas, columnas y rango de fechas) de Prensas o Lotes. LA RECOMENDADA.
 *  - CIW_EXPORTAR_SELECCION(config)         → el mismo diálogo para cualquier
 *    conjunto de datos: { archivo, secciones: [{ id, nombre, columnas:
 *    [[clave, título]], filas, campoFecha? }] }.
 *  - CIW_EXPORTAR(modulo, datos) y CIW_EXPORTAR_HOJAS(archivo, hojas): las de
 *    siempre, sin diálogo (todo el contenido); ahora también salen como tabla.
 *
 * Las columnas y sus títulos de Prensas/Lotes son los mismos de siempre.
 */
(function () {
  'use strict';

  var G = typeof window !== 'undefined' ? window : globalThis;

  /** Columnas de Prensas y Lotes: [clave en los datos, título de la columna]. */
  var COLUMNAS = {
    prensas: {
      LOTES: [
        ['lote', 'Lote'], ['variedad', 'Variedad'], ['origen', 'Lote de Origen'],
        ['ig', 'IG'], ['id_origen', 'ID Lote de Origen'], ['ot_prensado', 'OT de prensado'],
        ['litros', 'Litros Actuales'], ['dia_prensado', 'Día prensado'],
        ['prensa', 'Prensa'], ['so2_agregado', 'SO2 agregado'],
        ['comentario', 'Comentario'], ['accion', 'Acción'],
        ['comentario2', 'Comentario 2'], ['accion2', 'Acción 2'],
      ],
      ANALISIS: [
        ['lote', 'Lote'], ['mes', 'Mes'], ['fecha', 'Fecha de análisis'],
        ['etanol', 'Etanol [%]'], ['ph', 'PH'], ['av', 'Acidez Volátil [g/L]'],
        ['gluc', 'Gluc/Fruc'], ['malico', 'Ácido Málico [g/L]'],
        ['lactico', 'Ácido Láctico [g/ml]'], ['at', 'Acidez Total [g/L]'],
        ['azucar', 'Azúcar Reductor [g/L]'], ['so2l', 'SO2 L [mg/L]'],
        ['so2t', 'SO2 T [mg/L]'], ['ot', 'OT'],
      ],
    },
    lotes: {
      LOTES: [
        ['lote', 'Lote'], ['variedad', 'Variedad'], ['distrito', 'Distrito'],
        ['proyecto', 'Proyecto'], ['vinedo', 'Viñedo'], ['fecha_ingreso', 'Fecha de ingreso'],
        ['kilos', 'Kilos'], ['vasija_fa', 'Vasija FA'], ['vasija_actual', 'Vasija actual'],
        ['litros_actuales', 'Litros Actuales'], ['etapa', 'Etapa'],
        ['descube_fa', 'Descube FA'], ['mermo', 'Mermo'], ['hace_fml', 'Hace FML'],
      ],
      ANALISIS: [
        ['lote', 'Lote'], ['fecha_analisis', 'Fecha de análisis'], ['ph', 'PH'],
        ['av', 'Acidez Volátil [g/L]'], ['gluc_fruc', 'Gluc/Fruc'],
        ['malico', 'Ácido Málico [g/L]'], ['azucar_reductor', 'Azúcar Reductor [g/L]'],
        ['so2_libre', 'SO2 Libre [mg/L]'], ['so2_total', 'SO2 Total [mg/L]'],
      ],
      MOVIMIENTOS: [
        ['lote', 'Lote'], ['tipo', 'Tipo'], ['fecha', 'Fecha'],
        ['vasija_origen', 'Vasija origen'], ['vasija_destino', 'Vasija destino'],
        ['lote_destino', 'Lote destino'], ['litros', 'Litros'], ['estado', 'Estado'],
      ],
    },
  };

  /** Secciones de los datos que alimentan cada hoja. */
  var SECCIONES = {
    prensas: { LOTES: 'lotes', ANALISIS: 'analisis' },
    lotes: { LOTES: 'lotes', ANALISIS: 'analisis', MOVIMIENTOS: 'movimientos' },
  };

  /** Qué campo de cada hoja dice "de cuándo es" la fila (para el rango de fechas). */
  var CAMPO_FECHA = {
    prensas: { LOTES: 'dia_prensado', ANALISIS: 'fecha' },
    lotes: { LOTES: 'fecha_ingreso', ANALISIS: 'fecha_analisis', MOVIMIENTOS: 'fecha' },
  };

  var NOMBRE_HOJA = {
    LOTES: 'Lotes', ANALISIS: 'Análisis', MOVIMIENTOS: 'Movimientos',
  };

  /* ------------------------------------------------------------------ */
  /* Núcleo puro (probado en test/exportar-tabla.test.mjs)               */
  /* ------------------------------------------------------------------ */

  /** 'AAAA-MM-DD' de una fecha ISO (con o sin hora) o 'DD/MM/AAAA'; null si no se entiende. */
  function normalizarFecha(v) {
    if (v === undefined || v === null || v === '') return null;
    var s = String(v).trim();
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
    if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    return null;
  }

  /** Filas dentro de [desde, hasta] (AAAA-MM-DD, ambos opcionales). Con rango puesto, una
   * fila sin fecha entendible se deja afuera; sin rango, pasan todas. */
  function filtrarPorFecha(filas, campo, desde, hasta) {
    var d = normalizarFecha(desde), h = normalizarFecha(hasta);
    if ((!d && !h) || !campo) return (filas || []).slice();
    return (filas || []).filter(function (f) {
      var x = normalizarFecha((f || {})[campo]);
      return !!x && (!d || x >= d) && (!h || x <= h);
    });
  }

  /** Ancho de columna en caracteres: lo más largo entre el título y los primeros valores. */
  function anchoColumna(titulo, valores) {
    var max = String(titulo || '').length + 3;   // + la flecha del autofiltro
    (valores || []).slice(0, 500).forEach(function (v) {
      var n = v === undefined || v === null ? 0 : (v instanceof Date ? 10 : String(v).length);
      if (n > max) max = n;
    });
    return Math.max(8, Math.min(50, max + 2));
  }

  /** Nombre de hoja válido en Excel: sin []:*?/\, hasta 31 caracteres y sin repetir. */
  function nombreHojaSeguro(nombre, usados) {
    var base = String(nombre || 'Hoja').replace(/[\[\]:*?\/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Hoja';
    var n = base, i = 2;
    while (usados[n.toLowerCase()]) {
      var suf = ' ' + i++;
      n = base.slice(0, 31 - suf.length) + suf;
    }
    usados[n.toLowerCase()] = true;
    return n;
  }

  /** Nombre de tabla válido (letras, números y _; no empieza con número; único). */
  function nombreTablaSeguro(nombre, usados) {
    var base = 'T_' + String(nombre || 'Tabla').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9_]/g, '_');
    var n = base, i = 2;
    while (usados[n.toLowerCase()]) n = base + '_' + i++;
    usados[n.toLowerCase()] = true;
    return n;
  }

  /** Títulos únicos: Excel no admite dos columnas de tabla con el mismo nombre. */
  function titulosUnicos(titulos) {
    var vistos = {};
    return titulos.map(function (t) {
      var base = String(t === undefined || t === null || t === '' ? 'Columna' : t), n = base, i = 2;
      while (vistos[n.toLowerCase()]) n = base + ' (' + i++ + ')';
      vistos[n.toLowerCase()] = true;
      return n;
    });
  }

  function valorCelda(v) {
    if (v === undefined || v === null) return '';
    if (typeof v === 'number' || typeof v === 'boolean') return v;
    if (typeof v === 'object') { try { return JSON.stringify(v); } catch (e) { return String(v); } }
    return v;
  }

  /**
   * Del config del diálogo y lo elegido arma el plan de hojas:
   * seleccion = { secciones: { id: { activa, columnas:[clave] } }, desde, hasta }.
   * Sin `seleccion`, todo. Cada hoja del plan: { nombre, titulos, claves, filas:[[valores]] }.
   */
  function planDeExportacion(config, seleccion) {
    var sel = seleccion || {}, usados = {};
    var plan = [];
    (config.secciones || []).forEach(function (sec) {
      var s = sel.secciones && sel.secciones[sec.id];
      if (sel.secciones && (!s || !s.activa)) return;
      var elegidas = s && s.columnas ? sec.columnas.filter(function (c) { return s.columnas.indexOf(c[0]) >= 0; }) : sec.columnas;
      if (!elegidas.length) return;
      var filas = filtrarPorFecha(sec.filas, sec.campoFecha, sel.desde, sel.hasta);
      plan.push({
        id: sec.id,
        nombre: nombreHojaSeguro(sec.nombre || sec.id, usados),
        titulos: titulosUnicos(elegidas.map(function (c) { return c[1]; })),
        claves: elegidas.map(function (c) { return c[0]; }),
        filas: filas.map(function (f) { return elegidas.map(function (c) { return valorCelda((f || {})[c[0]]); }); }),
      });
    });
    return plan;
  }

  /**
   * Arma el libro con ExcelJS: una TABLA de Excel por hoja (autofiltro, estilo
   * con franjas), encabezado fijo y anchos a medida. `ExcelJS` se inyecta.
   * Una tabla de Excel no puede tener 0 filas de datos: una hoja sin filas
   * lleva una fila vacía.
   */
  function armarLibro(ExcelJS, plan) {
    var wb = new ExcelJS.Workbook();
    wb.creator = 'Plataforma CIW';
    wb.created = new Date();
    var tablas = {};
    plan.forEach(function (h) {
      var ws = wb.addWorksheet(h.nombre, { views: [{ state: 'frozen', ySplit: 1 }] });
      var filas = h.filas.length ? h.filas : [h.titulos.map(function () { return ''; })];
      ws.addTable({
        name: nombreTablaSeguro(h.nombre, tablas),
        ref: 'A1',
        headerRow: true,
        totalsRow: false,
        style: { theme: 'TableStyleMedium2', showRowStripes: true },
        columns: h.titulos.map(function (t) { return { name: t, filterButton: true }; }),
        rows: filas,
      });
      h.titulos.forEach(function (t, i) {
        ws.getColumn(i + 1).width = anchoColumna(t, filas.map(function (f) { return f[i]; }));
      });
    });
    return wb;
  }

  /* ------------------------------------------------------------------ */
  /* Salida                                                              */
  /* ------------------------------------------------------------------ */

  var _cargandoExcelJS = null;
  function cargarExcelJS() {
    if (G.ExcelJS) return Promise.resolve(G.ExcelJS);
    if (_cargandoExcelJS) return _cargandoExcelJS;
    _cargandoExcelJS = new Promise(function (ok, mal) {
      var s = document.createElement('script');
      s.src = '/shared/exceljs.min.js';
      s.onload = function () { G.ExcelJS ? ok(G.ExcelJS) : mal(new Error('ExcelJS no quedó definido')); };
      s.onerror = function () { mal(new Error('No se pudo cargar ExcelJS')); };
      document.head.appendChild(s);
    }).catch(function (e) { _cargandoExcelJS = null; throw e; });
    return _cargandoExcelJS;
  }

  function bajar(blob, archivo) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = archivo;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  function informar(titulo, texto) {
    if (G.CI && G.CI.informar) G.CI.informar({ titulo: titulo, texto: texto });
    else alert(titulo + '\n\n' + texto);
  }

  /** Plan sin XLSX estilizado: SheetJS, con autofiltro y anchos (sin franjas de tabla). */
  function descargarConSheetJS(archivo, plan) {
    var wb = XLSX.utils.book_new();
    plan.forEach(function (h) {
      var ws = XLSX.utils.aoa_to_sheet([h.titulos].concat(h.filas));
      ws['!cols'] = h.titulos.map(function (t, i) { return { wch: anchoColumna(t, h.filas.map(function (f) { return f[i]; })) }; });
      if (h.titulos.length) {
        ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(h.filas.length, 1), c: h.titulos.length - 1 } }) };
      }
      XLSX.utils.book_append_sheet(wb, ws, h.nombre);
    });
    XLSX.writeFile(wb, archivo);
  }

  /** Baja el plan como .xlsx con formato de tabla. */
  function descargarPlan(archivo, plan) {
    if (!plan.length) { informar('No hay nada para exportar', 'Elegí al menos una hoja con alguna columna.'); return Promise.resolve(false); }
    return cargarExcelJS().then(function (ExcelJS) {
      return armarLibro(ExcelJS, plan).xlsx.writeBuffer();
    }).then(function (buf) {
      bajar(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), archivo);
      return true;
    }).catch(function (e) {
      if (typeof XLSX === 'undefined') {
        informar('No se pudo exportar', 'No se pudo cargar la librería de Excel. Recargá la página e intentá de nuevo.');
        return false;
      }
      console.warn('Excel con formato de tabla no disponible, se exporta sin estilo:', e);
      descargarConSheetJS(archivo, plan);
      return true;
    });
  }

  var hoy = function () { return new Date().toISOString().slice(0, 10); };

  function configDeModulo(modulo, datos) {
    var cols = COLUMNAS[modulo], secs = SECCIONES[modulo];
    if (!cols) return null;
    return {
      archivo: (modulo === 'prensas' ? 'Lotes prensas' : 'Lotes CIW') + ' (export ' + hoy() + ').xlsx',
      secciones: Object.keys(cols).map(function (n) {
        return { id: n, nombre: NOMBRE_HOJA[n] || n, columnas: cols[n], filas: (datos || {})[secs[n]] || [], campoFecha: (CAMPO_FECHA[modulo] || {})[n] };
      }),
    };
  }

  /** Las de siempre, sin diálogo: todas las hojas y columnas, ahora como tabla. */
  function exportar(modulo, datos) {
    var cfg = configDeModulo(modulo, datos);
    if (!cfg) { informar('No se pudo exportar', 'No sé exportar el módulo ' + modulo + '.'); return Promise.resolve(false); }
    // Los nombres de hoja de siempre (LOTES, ANALISIS...) para que el archivo sea el de siempre.
    cfg.secciones.forEach(function (s) { s.nombre = s.id; });
    return descargarPlan(cfg.archivo, planDeExportacion(cfg));
  }

  /** `hojas` es [{nombre, columnas: [[clave, título]], filas}]. */
  function exportarHojas(nombreArchivo, hojas) {
    return descargarPlan(nombreArchivo, planDeExportacion({
      secciones: (hojas || []).map(function (h, i) { return { id: 'h' + i, nombre: h.nombre, columnas: h.columnas, filas: h.filas }; }),
    }));
  }

  /* ------------------------------------------------------------------ */
  /* Diálogo "¿Qué querés exportar?"                                     */
  /* ------------------------------------------------------------------ */

  var CSS =
    '.ciwx-ov{position:fixed;inset:0;z-index:1200;background:rgba(28,27,25,.45);display:flex;align-items:center;justify-content:center;padding:12px}' +
    '.ciwx{background:#F4F1EB;color:#1C1B19;border:1px solid #1C1B19;border-top:3px solid #1C1B19;border-radius:2px;width:min(560px,100%);max-height:92vh;overflow:auto;padding:20px 22px;font:14px/1.45 "IBM Plex Sans",system-ui,sans-serif;box-shadow:8px 8px 0 rgba(28,27,25,.08)}' +
    '.ciwx h2{margin:0 0 4px;font:500 24px/1.1 "Cormorant Garamond",Georgia,serif}' +
    '.ciwx p{margin:0 0 12px;color:#68625A;font-size:13px}' +
    '.ciwx fieldset{border:1px solid #D6D0C5;margin:0 0 10px;padding:8px 10px}.ciwx legend{padding:0 4px;font:500 10px "IBM Plex Sans",sans-serif;text-transform:uppercase;letter-spacing:1.6px;color:#68625A}' +
    '.ciwx label{display:flex;align-items:center;gap:8px;padding:3px 0;cursor:pointer}' +
    '.ciwx details{margin:2px 0 4px 26px;font-size:13px}.ciwx summary{cursor:pointer;color:#68625A}' +
    '.ciwx .ciwx-cols{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:0 12px;margin-top:4px}' +
    '.ciwx .ciwx-n{color:#68625A;font-size:12px}' +
    '.ciwx .ciwx-fechas{display:flex;flex-wrap:wrap;gap:8px 14px}.ciwx .ciwx-fechas label{flex-direction:column;align-items:flex-start;gap:3px}' +
    '.ciwx input[type=date]{background:#fff;color:#1C1B19;border:1px solid #D6D0C5;border-radius:2px;padding:6px 8px;font:14px "IBM Plex Sans",sans-serif}' +
    '.ciwx .ciwx-pie{display:flex;justify-content:flex-end;gap:8px;margin-top:14px;flex-wrap:wrap}' +
    '.ciwx button{background:transparent;color:#1C1B19;border:1px solid #1C1B19;border-radius:2px;padding:8px 15px;font:500 13px "IBM Plex Sans",sans-serif;cursor:pointer}' +
    '.ciwx button:hover{border-color:#5A1724;color:#5A1724}' +
    '.ciwx button.si{background:#5A1724;border-color:#5A1724;color:#F3EEE6}.ciwx button.si:hover{background:#43101A;color:#fff}' +
    '.ciwx button:disabled{opacity:.45;cursor:default}' +
    '.ciwx :focus-visible{outline:2px solid #5A1724;outline-offset:2px}';

  function el(tag, cls, texto) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (texto !== undefined) e.textContent = texto;
    return e;
  }

  /** Diálogo para elegir hojas, columnas y rango de fechas. Devuelve una promesa (true si exportó). */
  function exportarSeleccion(config) {
    return new Promise(function (resolver) {
      if (!document.getElementById('ciwx-css')) {
        var st = el('style'); st.id = 'ciwx-css'; st.textContent = CSS; document.head.appendChild(st);
      }
      var ov = el('div', 'ciwx-ov');
      var box = el('div', 'ciwx');
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'ciwx-t');
      var h = el('h2', '', 'Exportar a Excel'); h.id = 'ciwx-t';
      box.appendChild(h);
      box.appendChild(el('p', '', 'Elegí qué hojas y columnas querés. El archivo sale como tabla de Excel: con filtros, encabezado fijo y columnas a medida.'));

      var hayFecha = config.secciones.some(function (s) { return !!s.campoFecha; });
      var refs = {};
      var fs = el('fieldset'); fs.appendChild(el('legend', '', 'Qué exportar'));
      config.secciones.forEach(function (sec) {
        var fila = el('label');
        var cb = el('input'); cb.type = 'checkbox'; cb.checked = true;
        fila.appendChild(cb);
        fila.appendChild(el('span', '', sec.nombre));
        var n = el('span', 'ciwx-n', '(' + (sec.filas || []).length + ' filas)');
        fila.appendChild(n);
        fs.appendChild(fila);
        var det = el('details');
        det.appendChild(el('summary', '', 'Columnas'));
        var grid = el('div', 'ciwx-cols');
        var cols = sec.columnas.map(function (c) {
          var l = el('label'); var x = el('input'); x.type = 'checkbox'; x.checked = true;
          l.appendChild(x); l.appendChild(el('span', '', c[1])); grid.appendChild(l);
          return { clave: c[0], cb: x };
        });
        det.appendChild(grid);
        fs.appendChild(det);
        cb.addEventListener('change', function () { cols.forEach(function (c) { c.cb.checked = cb.checked; }); });
        refs[sec.id] = { cb: cb, cols: cols };
      });
      box.appendChild(fs);

      var desde = el('input'), hasta = el('input');
      desde.type = 'date'; hasta.type = 'date';
      if (hayFecha) {
        var fz = el('fieldset'); fz.appendChild(el('legend', '', 'Rango de fechas (opcional)'));
        var fila2 = el('div', 'ciwx-fechas');
        var l1 = el('label', '', 'Desde'); l1.appendChild(desde);
        var l2 = el('label', '', 'Hasta'); l2.appendChild(hasta);
        fila2.appendChild(l1); fila2.appendChild(l2); fz.appendChild(fila2);
        fz.appendChild(el('p', 'ciwx-n', 'Se aplica a las hojas que tienen fecha. Con un rango puesto, las filas sin fecha quedan afuera.'));
        box.appendChild(fz);
      }

      var pie = el('div', 'ciwx-pie');
      var no = el('button', '', 'Cancelar'); no.type = 'button';
      var si = el('button', 'si', 'Exportar'); si.type = 'button';
      pie.appendChild(no); pie.appendChild(si); box.appendChild(pie);
      ov.appendChild(box); document.body.appendChild(ov);
      si.focus();

      function cerrar(v) { document.removeEventListener('keydown', tecla); ov.remove(); resolver(v); }
      function tecla(e) { if (e.key === 'Escape') cerrar(false); }
      document.addEventListener('keydown', tecla);
      ov.addEventListener('mousedown', function (e) { if (e.target === ov) cerrar(false); });
      no.addEventListener('click', function () { cerrar(false); });
      si.addEventListener('click', function () {
        var seleccion = { secciones: {}, desde: desde.value, hasta: hasta.value };
        config.secciones.forEach(function (sec) {
          var r = refs[sec.id];
          seleccion.secciones[sec.id] = { activa: r.cb.checked || r.cols.some(function (c) { return c.cb.checked; }),
            columnas: r.cols.filter(function (c) { return c.cb.checked; }).map(function (c) { return c.clave; }) };
        });
        var plan = planDeExportacion(config, seleccion);
        if (!plan.length) { informar('No hay nada para exportar', 'Elegí al menos una hoja con alguna columna.'); return; }
        si.disabled = true; si.textContent = 'Exportando…';
        descargarPlan(config.archivo || ('Exportación (' + hoy() + ').xlsx'), plan).then(function (ok) { cerrar(ok); });
      });
    });
  }

  /** Prensas o Lotes: el diálogo con sus hojas y columnas. */
  function exportarAsistente(modulo, datos) {
    var cfg = configDeModulo(modulo, datos);
    if (!cfg) { informar('No se pudo exportar', 'No sé exportar el módulo ' + modulo + '.'); return Promise.resolve(false); }
    return exportarSeleccion(cfg);
  }

  G.CIW_EXPORTAR_HOJAS = exportarHojas;
  G.CIW_EXPORTAR = exportar;
  G.CIW_EXPORTAR_ASISTENTE = exportarAsistente;
  G.CIW_EXPORTAR_SELECCION = exportarSeleccion;
  G.CIW_EXPORTAR_NUCLEO = {
    normalizarFecha: normalizarFecha, filtrarPorFecha: filtrarPorFecha, anchoColumna: anchoColumna,
    nombreHojaSeguro: nombreHojaSeguro, nombreTablaSeguro: nombreTablaSeguro, titulosUnicos: titulosUnicos,
    planDeExportacion: planDeExportacion, armarLibro: armarLibro, configDeModulo: configDeModulo,
  };
})();
