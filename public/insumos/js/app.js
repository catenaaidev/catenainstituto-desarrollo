/* Insumos secos: escanear, stock, faltantes y movimientos.
 * Todo texto que viene del servidor pasa por esc() antes de ir a innerHTML. */
(function () {
  'use strict';
  var API = '/insumos/api';
  var yo = { rol: (window.CIW && window.CIW.rol) || null };
  var catalogo = [];
  var vista = 'escanear';
  var camara = null;
  var turnoCamara = 0;
  var turnoCodigo = 0;
  var insumoEscaneado = null;
  var codigoEscaneado = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(id) { return document.getElementById(id); }
  function puedeEscribir() { return yo.rol === 'admin' || yo.rol === 'editor'; }
  function num(n) { return Number(n).toLocaleString('es-AR', { maximumFractionDigits: 3 }); }
  function hoy() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'op-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  }
  function normCodigo(s) { return String(s || '').replace(/\s+/g, '').toUpperCase(); }

  function avisar(texto, tipo) {
    var d = document.createElement('div');
    d.className = tipo || '';
    d.textContent = texto;
    $('aviso').appendChild(d);
    setTimeout(function () { d.remove(); }, tipo === 'mal' ? 7000 : 3500);
  }

  async function api(ruta, cuerpo) {
    var opts = cuerpo === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) };
    try {
      var r = await fetch(API + ruta, opts);
      var datos = await r.json().catch(function () { return {}; });
      if (r.status === 401) avisar('Tu sesión se cerró. Iniciá sesión de nuevo; lo cargado sigue en pantalla.', 'mal');
      return { ok: r.ok, status: r.status, datos: datos };
    } catch (e) {
      return { ok: false, status: 0, datos: { error: 'sin_red', detalles: ['Sin conexión. Probá de nuevo en unos segundos.'] } };
    }
  }
  function mensajeError(r) {
    var d = r.datos || {};
    return (d.detalles && d.detalles.join(' ')) || d.error || 'No se pudo completar la operación.';
  }

  /* ---------- Ventana modal ---------- */
  var snapModal = {}, turnoModal = 0;
  function valoresModal() {
    var v = {};
    Array.prototype.forEach.call($('caja').querySelectorAll('input, select, textarea'), function (el, n) {
      if (el.type === 'hidden' || el.type === 'button' || el.type === 'submit') return;
      v[el.id || el.name || ('campo' + n)] = el.type === 'checkbox' ? String(el.checked) : el.value;
    });
    return v;
  }
  function abrir(html) {
    turnoModal++;
    $('caja').innerHTML = html;
    $('modal').classList.add('abierto');
    snapModal = valoresModal();
    var f = $('caja').querySelector('[data-foco]');
    if (f) f.focus();
  }
  function cerrar() { if ($('caja').dataset.guardando === '1') return; $('modal').classList.remove('abierto'); $('caja').innerHTML = ''; $('caja').onclick = null; }

  /* Pregunta dentro del mismo diálogo (sin tapar ni vaciar el formulario). Devuelve true si
     la persona elige "si". Esc y el botón "no" responden que no; el foco arranca en "no". */
  function confirmarEnDialogo(texto, si, no) {
    return new Promise(function (resolver) {
      var viejo = $('conf-dlg');
      if (viejo) viejo.remove();
      var d = document.createElement('div');
      d.id = 'conf-dlg';
      d.setAttribute('role', 'alertdialog');
      d.style.cssText = 'margin-top:14px;padding:12px;border:2px solid var(--nook);background:var(--nook-tinte)';
      d.innerHTML = '<p style="margin:0 0 10px;font-weight:600">' + esc(texto) + '</p>' +
        '<div class="pie" style="margin-top:0"><button type="button" class="ci-btn" data-r="no">' + esc(no) + '</button>' +
        '<button type="button" class="ci-btn primario" data-r="si">' + esc(si) + '</button></div>';
      $('caja').appendChild(d);
      function fin(v) { document.removeEventListener('keydown', tecla, true); d.remove(); resolver(v); }
      function tecla(e) { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); fin(false); } }
      document.addEventListener('keydown', tecla, true);
      d.addEventListener('click', function (e) { var b = e.target.closest('button[data-r]'); if (b) fin(b.dataset.r === 'si'); });
      d.querySelector('[data-r="no"]').focus();
    });
  }
  // Clic afuera o Esc: si hay datos tipeados, antes de perderlos se pregunta.
  async function pedirCerrar() {
    if (!$('modal').classList.contains('abierto') || $('caja').dataset.guardando === '1' || $('conf-dlg')) return;
    var turno = turnoModal;
    if (InsumosOT.hayDatosSinGuardar(snapModal, valoresModal())) {
      var descartar = await confirmarEnDialogo('Tenés datos sin guardar. Si cerrás, se pierden.', 'Descartar', 'Seguir editando');
      if (!descartar || turno !== turnoModal) return;
    }
    cerrar();
  }
  $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) pedirCerrar(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') pedirCerrar(); });

  /* ---------- Órdenes de trabajo (sugerencias de OT) ---------- */
  // Mismo origen que Barriles: GET /ordenes/api/lista. Sin acceso o sin red queda null
  // y la OT es texto libre.
  var ordenes = null, ordenesTs = 0, ordenesEnCurso = null;
  function cargarOrdenes() {
    if (ordenesEnCurso) return ordenesEnCurso;
    if (ordenes && Date.now() - ordenesTs < 300000) return Promise.resolve(ordenes);
    ordenesEnCurso = (async function () {
      try {
        var r = await fetch('/ordenes/api/lista', { cache: 'no-store' });
        if (r.ok) { var j = await r.json(); ordenes = Array.isArray(j.ordenes) ? j.ordenes : null; ordenesTs = Date.now(); }
        else ordenes = null;
      } catch (e) { ordenes = null; }
      ordenesEnCurso = null;
      return ordenes;
    })();
    return ordenesEnCurso;
  }
  function pintarSugerenciasOT() {
    var dl = $('m-ot-lista');
    if (!dl) return;
    dl.innerHTML = InsumosOT.otSugerencias(ordenes).map(function (o) {
      var det = [o.fecha, o.tipo, (o.lotes || []).length ? 'lote ' + o.lotes.join(', ') : ''].filter(Boolean).join(' · ');
      return '<option value="' + esc(o.numero) + '" label="' + esc(det) + '"></option>';
    }).join('');
  }

  /* Dejar todo listo para el siguiente envase: con lector USB el cursor vuelve al casillero;
     con cámara se reactiva (el permiso ya está dado). */
  function listoParaSiguiente() {
    if (vista !== 'escanear' || $('modal').classList.contains('abierto')) return;
    if (HAY_DETECTOR) activarCamara();
    else if ($('codigo')) { $('codigo').value = ''; $('codigo').focus(); }
  }

  /* ---------- Datos ---------- */
  async function cargarCatalogo() {
    var r = await api('/catalogo?inactivos=1');
    if (r.ok) catalogo = r.datos.insumos || [];
    else avisar(mensajeError(r), 'mal');
    var f = catalogo.filter(function (i) { return i.activo && i.faltante; }).length;
    var n = $('n-falt');
    n.hidden = !f;
    n.textContent = f;
    return r.ok;
  }
  function activos() { return catalogo.filter(function (i) { return i.activo; }); }
  function porId(id) { return catalogo.filter(function (i) { return i.id === id; })[0]; }

  /* ---------- Pestañas ---------- */
  function mostrar(v) {
    vista = v;
    turnoCodigo++;
    insumoEscaneado = null;
    detenerCamara();
    ['escanear', 'stock', 'faltantes', 'movimientos'].forEach(function (k) { $('v-' + k).hidden = k !== v; });
    Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) {
      b.setAttribute('aria-selected', b.dataset.vista === v ? 'true' : 'false');
    });
    try { history.replaceState(null, '', '#' + v); } catch (e) { /* sin historial */ }
    if (v === 'escanear') pintarEscanear();
    if (v === 'stock') cargarCatalogo().then(pintarStock);
    if (v === 'faltantes') pintarFaltantes();
    if (v === 'movimientos') pintarMovimientos();
  }
  $('tabs').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-vista]');
    if (b) mostrar(b.dataset.vista);
  });

  /* ---------- Escanear ---------- */
  var HAY_DETECTOR = 'BarcodeDetector' in window && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  function pintarEscanear() {
    $('v-escanear').innerHTML =
      '<div class="panel"><h2>Escanear un envase</h2>' +
      (HAY_DETECTOR
        ? '<video id="video" playsinline muted hidden></video><div class="fila"><button class="ci-btn primario fijo" id="cam-on">Activar cámara</button><button class="ci-btn fijo" id="cam-off" hidden>Detener cámara</button></div>'
        : '<p class="vacio">Este navegador no lee códigos con la cámara. Usá un lector USB (tipea el código y Enter) o escribilo a mano.</p>') +
      '<form id="form-codigo" class="fila" style="margin-top:12px"><div class="ci-campo"><label for="codigo">Código de barras (lector o a mano)</label>' +
      '<input type="text" id="codigo" inputmode="text" maxlength="64" autocomplete="off" autocapitalize="off" spellcheck="false" data-foco></div>' +
      '<button class="ci-btn primario fijo" type="submit">Buscar</button></form></div><div id="resultado"></div>';
    var f = $('codigo');
    if (f && !HAY_DETECTOR) f.focus();
  }

  function detenerCamara() {
    turnoCamara++;
    if (!camara) { if ($('cam-on')) $('cam-on').disabled = false; return; }
    clearInterval(camara.timer);
    camara.stream.getTracks().forEach(function (t) { t.stop(); });
    camara = null;
    var v = $('video');
    if (v) { v.srcObject = null; v.hidden = true; }
    if ($('cam-on')) { $('cam-on').disabled = false; $('cam-on').hidden = false; $('cam-off').hidden = true; }
  }

  async function activarCamara() {
    if (camara || !$('cam-on') || $('cam-on').disabled) return;
    var turno = ++turnoCamara, stream = null, timer = null;
    $('cam-on').disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      if (turno !== turnoCamara || vista !== 'escanear') { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      var formats = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'];
      if (typeof BarcodeDetector.getSupportedFormats === 'function') {
        var soportados = await BarcodeDetector.getSupportedFormats();
        formats = formats.filter(function (f) { return soportados.indexOf(f) >= 0; });
      }
      if (turno !== turnoCamara || vista !== 'escanear') { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      if (!formats.length) throw new Error('sin formatos');
      var detector = new BarcodeDetector({ formats: formats });
      var v = $('video');
      v.srcObject = stream;
      v.hidden = false;
      camara = { stream: stream, timer: null };
      await v.play();
      if (turno !== turnoCamara || !camara) return;
      $('cam-on').hidden = true;
      $('cam-off').hidden = false;
      var leyendo = false;
      timer = setInterval(async function () {
        if (turno !== turnoCamara || leyendo || v.readyState < 2) return;
        leyendo = true;
        try {
          var cods = await detector.detect(v);
          if (turno !== turnoCamara || vista !== 'escanear') return;
          var c = cods.length ? normCodigo(cods[0].rawValue) : '';
          if (c) {
            if (navigator.vibrate) navigator.vibrate(60);
            $('codigo').value = c;
            detenerCamara(); // una lectura por activación, evita cambiar de insumo durante un movimiento
            procesarCodigo(c);
          }
        } catch (e) { /* cuadro ilegible */ }
        finally { leyendo = false; }
      }, 300);
      camara.timer = timer;
    } catch (e) {
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      if (turno === turnoCamara) {
        detenerCamara();
        avisar('No se pudo abrir la cámara. Revisá el permiso o usá el lector/manual.', 'mal');
      }
    }
  }

  async function procesarCodigo(c) {
    var turno = ++turnoCodigo;
    insumoEscaneado = null;
    c = normCodigo(c);
    var res = $('resultado');
    if (res) res.textContent = '';
    if (!c || c.length > 64) { avisar('Ingresá un código válido.', 'mal'); return; }
    var r = await api('/codigo/' + encodeURIComponent(c));
    if (turno !== turnoCodigo || vista !== 'escanear') return;
    if (r.ok) { panelInsumo(r.datos.insumo, c); return; }
    if (r.status === 404) { panelDesconocido(c); return; }
    avisar(mensajeError(r), 'mal');
  }

  function panelInsumo(i, codigo) {
    var res = $('resultado');
    if (!res || vista !== 'escanear') return;
    insumoEscaneado = i;
    codigoEscaneado = codigo;
    res.innerHTML =
      '<div class="panel"><div class="ci-pg-head" style="margin:0"><div><h2 style="margin:0">' + esc(i.nombre) + '</h2>' +
      '<p>' + esc(i.categoria || 'Sin categoría') + ' · código ' + esc(codigo || '') + (i.activo ? '' : ' · <b>dado de baja</b>') + '</p></div></div>' +
      '<div class="stock">' + esc(num(i.stock)) + ' <small>' + esc(i.unidad) + ' en stock · mínimo ' + esc(num(i.stock_minimo)) + '</small></div>' +
      (i.faltante ? '<span class="ci-pill mal">Faltante: reponer</span>' : '<span class="ci-pill ok">Stock suficiente</span>') +
      (puedeEscribir() && i.activo
        ? '<div class="grande"><button class="ci-btn primario" data-mov="ingreso" data-id="' + esc(i.id) + '">+ Ingreso</button>' +
          '<button class="ci-btn" data-mov="egreso" data-id="' + esc(i.id) + '">− Egreso</button></div>' +
          '<p style="margin:10px 0 0"><button class="ci-btn chico" data-mov="ajuste" data-id="' + esc(i.id) + '">Ajuste de inventario</button></p>'
        : '<p class="vacio">' + (i.activo ? 'Tu rol solo permite consultar.' : 'Reactivalo desde Stock para moverlo.') + '</p>') +
      '</div>';
  }

  function panelDesconocido(c) {
    var res = $('resultado');
    if (!res) return;
    var opts = activos().map(function (i) { return '<option value="' + esc(i.id) + '">' + esc(i.nombre) + '</option>'; }).join('');
    res.innerHTML = '<div class="panel"><h2>Código nuevo</h2><p>El código <b>' + esc(c) + '</b> todavía no está en el catálogo.</p>' +
      (puedeEscribir()
        ? '<div class="ci-campo"><label for="asoc-sel">Asociarlo a un insumo existente</label><div class="fila"><select id="asoc-sel"><option value="">Elegí un insumo…</option>' + opts + '</select>' +
          '<button class="ci-btn fijo" data-asociar="' + esc(c) + '">Asociar</button></div></div>' +
          '<p style="margin:14px 0 0"><button class="ci-btn primario" data-nuevo="' + esc(c) + '">Crear insumo nuevo con este código</button></p>'
        : '<p class="vacio">Pedile a quien administra el catálogo que lo dé de alta.</p>') + '</div>';
  }

  $('v-escanear').addEventListener('click', async function (e) {
    var t = e.target.closest('button');
    if (!t) return;
    if (t.id === 'cam-on') activarCamara();
    else if (t.id === 'cam-off') detenerCamara();
    else if (t.dataset.mov && insumoEscaneado && insumoEscaneado.id === t.dataset.id) {
      detenerCamara();
      var codigoLeido = codigoEscaneado;
      dialogoMov(insumoEscaneado, t.dataset.mov, function () { if (vista === 'escanear') procesarCodigo(codigoLeido); });
    }
    else if (t.dataset.nuevo) dialogoInsumo(null, t.dataset.nuevo, function (i) { panelInsumo(i, t.dataset.nuevo); });
    else if (t.dataset.asociar) {
      var id = $('asoc-sel').value;
      if (!id) { avisar('Elegí el insumo al que pertenece el código.', 'mal'); return; }
      t.disabled = true;
      var turnoAsociar = turnoCodigo;
      var r = await api('/catalogo/' + encodeURIComponent(id) + '/codigos', { codigo: t.dataset.asociar });
      t.disabled = false;
      if (!r.ok) { avisar(mensajeError(r), 'mal'); return; }
      avisar('Código asociado.', 'ok');
      await cargarCatalogo();
      if (turnoAsociar === turnoCodigo && vista === 'escanear') panelInsumo(r.datos.insumo, t.dataset.asociar);
    }
  });
  $('v-escanear').addEventListener('submit', function (e) {
    if (e.target.id !== 'form-codigo') return;
    e.preventDefault();
    detenerCamara();
    var c = $('codigo').value;
    procesarCodigo(c);
    $('codigo').select();
  });

  /* ---------- Movimiento rápido ---------- */
  function dialogoMov(i, tipo, despues) {
    if (!i) return;
    var op = uuid(); // la misma op en cada reintento: no se duplica el movimiento
    var titulo = { ingreso: 'Ingreso', egreso: 'Egreso', ajuste: 'Ajuste de inventario' }[tipo];
    abrir('<h2>' + esc(titulo) + '</h2><p style="margin:0;color:var(--muted)">' + esc(i.nombre) + ' · stock actual ' + esc(num(i.stock)) + ' ' + esc(i.unidad) + '</p>' +
      '<form id="f-mov">' +
      '<div class="ci-campo"><label for="m-cant">' + (tipo === 'ajuste' ? 'Cantidad contada (' + esc(i.unidad) + ')' : 'Cantidad (' + esc(i.unidad) + ')') + '</label>' +
      '<input type="number" id="m-cant" inputmode="decimal" step="any" min="0" required data-foco></div>' +
      (tipo === 'ingreso' ? '<div class="ci-campo"><label for="m-lote">Lote del proveedor (opcional)</label><input type="text" id="m-lote" maxlength="100"></div>' : '') +
      (tipo === 'egreso' ? '<div class="ci-campo"><label for="m-ot">N° de OT (opcional)</label><input type="text" id="m-ot" maxlength="60" list="m-ot-lista" autocomplete="off"><datalist id="m-ot-lista"></datalist></div>' : '') +
      '<div class="ci-campo"><label for="m-mot">' + (tipo === 'ajuste' ? 'Motivo (obligatorio)' : 'Motivo / remito (opcional)') + '</label><input type="text" id="m-mot" maxlength="500"' + (tipo === 'ajuste' ? ' required' : '') + '></div>' +
      '<div class="ci-campo"><label for="m-fecha">Fecha</label><input type="date" id="m-fecha" value="' + hoy() + '" required></div>' +
      '<p class="err" id="m-err" role="alert"></p>' +
      '<div class="pie"><button type="button" class="ci-btn" id="m-cancel">Cancelar</button><button type="submit" class="ci-btn primario" id="m-ok">Guardar</button></div></form>');
    $('m-cancel').onclick = cerrar;
    if (tipo === 'egreso') cargarOrdenes().then(pintarSugerenciasOT);
    $('f-mov').onsubmit = async function (e) {
      e.preventDefault();
      var ok = $('m-ok');
      if (ok.disabled) return; // doble clic
      ok.disabled = true;
      $('m-err').textContent = '';
      // La OT, si se escribió, tiene que existir: si no figura entre las órdenes, se confirma.
      if ($('m-ot') && $('m-ot').value.trim()) {
        if (ordenesEnCurso) await ordenesEnCurso;
        if (InsumosOT.otPideConfirmar($('m-ot').value, ordenes)) {
          var sigue = await confirmarEnDialogo('La OT "' + $('m-ot').value.trim() + '" no figura entre las órdenes de trabajo. ¿Guardar el egreso igual?', 'Guardar igual', 'Corregir OT');
          if (!sigue) { if ($('m-ok') === ok) { ok.disabled = false; $('m-ot').focus(); } return; }
        }
      }
      var cuerpo = { op: op, insumo_id: i.id, tipo: tipo, fecha: $('m-fecha').value, motivo: $('m-mot').value };
      if (tipo === 'ajuste') { cuerpo.contado = $('m-cant').value; cuerpo.stock_esperado = i.stock; } else cuerpo.cantidad = $('m-cant').value;
      if ($('m-lote')) cuerpo.lote_proveedor = $('m-lote').value;
      if ($('m-ot')) cuerpo.ot = $('m-ot').value;
      $('caja').dataset.guardando = '1';
      var r = await api('/movimientos', cuerpo);
      delete $('caja').dataset.guardando;
      if (!r.ok) {
        if ($('m-ok') === ok) { $('m-err').textContent = mensajeError(r); ok.disabled = r.datos.error === 'stock_cambio'; }
        if (r.datos.error === 'stock_cambio') { await cargarCatalogo(); if (vista === 'stock') pintarStock(); else if (vista === 'escanear' && codigoEscaneado) procesarCodigo(codigoEscaneado); }
        return;
      }
      cerrar();
      avisar(r.datos.repetida ? 'Ese movimiento ya estaba registrado.' : titulo + ' registrado. Stock: ' + num(r.datos.insumo.stock) + ' ' + r.datos.insumo.unidad, 'ok');
      await cargarCatalogo();
      if (despues) despues();
      listoParaSiguiente();
    };
  }

  /* ---------- Alta / edición de insumo ---------- */
  function dialogoInsumo(i, codigoInicial, despues) {
    var cods = i ? i.codigos_barras.slice() : (codigoInicial ? [codigoInicial] : []);
    var cats = {};
    catalogo.forEach(function (x) { if (x.categoria) cats[x.categoria] = 1; });
    abrir('<h2>' + (i ? 'Editar insumo' : 'Nuevo insumo') + '</h2><form id="f-ins">' +
      '<div class="ci-campo"><label for="i-nom">Nombre</label><input type="text" id="i-nom" maxlength="200" required data-foco value="' + esc(i ? i.nombre : '') + '"></div>' +
      '<div class="ci-campo"><label for="i-cat">Categoría</label><input type="text" id="i-cat" list="i-cats" maxlength="200" placeholder="corchos, cápsulas, etiquetas, cajas…" value="' + esc(i ? i.categoria : '') + '">' +
      '<datalist id="i-cats">' + Object.keys(cats).map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist></div>' +
      '<div class="fila"><div class="ci-campo"><label for="i-uni">Unidad</label><input type="text" id="i-uni" maxlength="20" value="' + esc(i ? i.unidad : 'u') + '"></div>' +
      '<div class="ci-campo"><label for="i-min">Stock mínimo</label><input type="number" id="i-min" inputmode="decimal" step="any" min="0" value="' + esc(i ? i.stock_minimo : 0) + '"></div></div>' +
      '<div class="ci-campo"><label for="i-prov">Proveedor (opcional)</label><input type="text" id="i-prov" maxlength="200" value="' + esc(i ? i.proveedor : '') + '"></div>' +
      '<div class="ci-campo"><label for="i-cod">Códigos de barras (uno por línea)</label><textarea id="i-cod" rows="3" spellcheck="false">' + esc(cods.join('\n')) + '</textarea>' +
      '<p class="ci-ayuda">Un envase puede traer más de un código (EAN de unidad y de caja, por ejemplo).</p></div>' +
      '<p class="err" id="i-err" role="alert"></p>' +
      '<div class="pie"><button type="button" class="ci-btn" id="i-cancel">Cancelar</button><button type="submit" class="ci-btn primario" id="i-ok">Guardar</button></div></form>');
    $('i-cancel').onclick = cerrar;
    $('f-ins').onsubmit = async function (e) {
      e.preventDefault();
      var ok = $('i-ok');
      if (ok.disabled) return;
      ok.disabled = true;
      $('i-err').textContent = '';
      var nuevos = [];
      $('i-cod').value.split(/\r?\n/).forEach(function (l) { var c = normCodigo(l); if (c && nuevos.indexOf(c) < 0) nuevos.push(c); });
      var campos = { nombre: $('i-nom').value, categoria: $('i-cat').value, unidad: $('i-uni').value, stock_minimo: $('i-min').value, proveedor: $('i-prov').value };
      var r, guardado;
      if (!i) {
        r = await api('/catalogo', Object.assign({ codigos_barras: nuevos }, campos));
        if (r.ok) guardado = r.datos.insumo;
      } else {
        r = await api('/catalogo/' + encodeURIComponent(i.id), campos);
        if (r.ok) {
          guardado = r.datos.insumo;
          var quitar = i.codigos_barras.filter(function (c) { return nuevos.indexOf(c) < 0; });
          var agregar = nuevos.filter(function (c) { return i.codigos_barras.indexOf(c) < 0; });
          for (var k = 0; k < quitar.length && r.ok; k++) { r = await api('/catalogo/' + encodeURIComponent(i.id) + '/codigos/quitar', { codigo: quitar[k] }); }
          for (var j = 0; j < agregar.length && r.ok; j++) { r = await api('/catalogo/' + encodeURIComponent(i.id) + '/codigos', { codigo: agregar[j] }); }
          if (r.ok) guardado = r.datos.insumo;
        }
      }
      if (!r.ok) { $('i-err').textContent = mensajeError(r); ok.disabled = false; return; }
      cerrar();
      avisar('Insumo guardado.', 'ok');
      await cargarCatalogo();
      if (vista === 'stock') pintarStock();
      if (despues) despues(guardado);
    };
  }

  /* ---------- Stock ---------- */
  var filtro = { q: '', cat: '', bajas: false };
  function pintarStock() {
    var cats = {};
    catalogo.forEach(function (x) { if (x.categoria) cats[x.categoria] = 1; });
    $('v-stock').innerHTML =
      '<div class="ci-tbar"><div class="ci-campo" style="margin:0;flex:1 1 200px"><label for="s-q">Buscar</label><input type="text" id="s-q" value="' + esc(filtro.q) + '" placeholder="Nombre o código"></div>' +
      '<div class="ci-campo" style="margin:0"><label for="s-cat">Categoría</label><select id="s-cat"><option value="">Todas</option>' +
      Object.keys(cats).sort().map(function (c) { return '<option' + (c === filtro.cat ? ' selected' : '') + ' value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('') + '</select></div>' +
      '<label style="display:flex;gap:6px;align-items:center;min-height:var(--ci-tap)"><input type="checkbox" id="s-bajas"' + (filtro.bajas ? ' checked' : '') + '> Ver dados de baja</label>' +
      (puedeEscribir() ? '<button class="ci-btn primario fijo" id="s-nuevo">+ Nuevo insumo</button>' : '') + '</div>' +
      '<div class="tabla-w"><table class="ci-tabla"><thead><tr><th>Insumo</th><th>Categoría</th><th class="num">Stock</th><th class="num">Mínimo</th><th></th></tr></thead><tbody id="s-cuerpo"></tbody></table></div>';
    pintarFilas();
  }
  function pintarFilas() {
    var q = filtro.q.toLowerCase();
    var qc = normCodigo(filtro.q);
    var filas = catalogo.filter(function (i) {
      if (!i.activo && !filtro.bajas) return false;
      if (filtro.cat && i.categoria !== filtro.cat) return false;
      if (!q) return true;
      return i.nombre.toLowerCase().indexOf(q) >= 0 || i.codigos_barras.some(function (c) { return c.indexOf(qc) >= 0; });
    });
    $('s-cuerpo').innerHTML = filas.length ? filas.map(function (i) {
      return '<tr class="' + (i.activo && i.faltante ? 'falta' : '') + '"><td>' + esc(i.nombre) + (i.activo ? '' : ' <span class="ci-pill neutro">baja</span>') +
        (i.proveedor ? '<br><small style="color:var(--muted)">' + esc(i.proveedor) + '</small>' : '') + '</td><td>' + esc(i.categoria) + '</td>' +
        '<td class="num"><b>' + esc(num(i.stock)) + '</b> ' + esc(i.unidad) + '</td><td class="num">' + esc(num(i.stock_minimo)) + '</td><td class="acc">' +
        (puedeEscribir()
          ? (i.activo ? '<button class="ci-btn chico" data-mov="ingreso" data-id="' + esc(i.id) + '">Mover</button> ' : '') +
            '<button class="ci-btn chico" data-edit="' + esc(i.id) + '">Editar</button> ' +
            '<button class="ci-btn chico ' + (i.activo ? 'peligro' : '') + '" data-baja="' + esc(i.id) + '">' + (i.activo ? 'Baja' : 'Reactivar') + '</button>'
          : '') + '</td></tr>';
    }).join('') : '<tr><td colspan="5" class="vacio">No hay insumos para mostrar.</td></tr>';
  }
  $('v-stock').addEventListener('input', function (e) {
    if (e.target.id === 's-q') { filtro.q = e.target.value; pintarFilas(); }
  });
  $('v-stock').addEventListener('change', function (e) {
    if (e.target.id === 's-cat') { filtro.cat = e.target.value; pintarFilas(); }
    if (e.target.id === 's-bajas') { filtro.bajas = e.target.checked; pintarFilas(); }
  });
  $('v-stock').addEventListener('click', async function (e) {
    var t = e.target.closest('button');
    if (!t) return;
    if (t.id === 's-nuevo') dialogoInsumo(null, '', null);
    else if (t.dataset.edit) dialogoInsumo(porId(t.dataset.edit), '', null);
    else if (t.dataset.mov) dialogoMovElegir(porId(t.dataset.id));
    else if (t.dataset.baja) {
      var i = porId(t.dataset.baja);
      t.disabled = true;
      var r = await api('/catalogo/' + encodeURIComponent(i.id) + (i.activo ? '/baja' : '/reactivar'), {});
      if (!r.ok) { avisar(mensajeError(r), 'mal'); t.disabled = false; return; }
      avisar(i.activo ? 'Insumo dado de baja (el historial se conserva).' : 'Insumo reactivado.', 'ok');
      await cargarCatalogo();
      pintarStock();
    }
  });
  function dialogoMovElegir(i) {
    abrir('<h2>' + esc(i.nombre) + '</h2><p style="color:var(--muted)">Stock actual: ' + esc(num(i.stock)) + ' ' + esc(i.unidad) + '</p>' +
      '<div class="grande"><button class="ci-btn primario" data-t="ingreso">+ Ingreso</button><button class="ci-btn" data-t="egreso">− Egreso</button></div>' +
      '<p style="margin:12px 0 0"><button class="ci-btn chico" data-t="ajuste">Ajuste de inventario</button> <button class="ci-btn chico" data-t="hist">Ver historial</button></p>' +
      '<div class="pie"><button class="ci-btn" data-t="x">Cerrar</button></div>');
    $('caja').onclick = function (e) {
      var b = e.target.closest('button[data-t]');
      if (!b) return;
      $('caja').onclick = null;
      var t = b.dataset.t;
      if (t === 'x') cerrar();
      else if (t === 'hist') { cerrar(); mostrar('movimientos'); }
      else dialogoMov(i, t, function () { if (vista === 'stock') pintarStock(); });
    };
  }

  /* ---------- Faltantes ---------- */
  async function pintarFaltantes() {
    var r = await api('/faltantes');
    if (!r.ok) { avisar(mensajeError(r), 'mal'); return; }
    var l = r.datos.faltantes || [];
    $('v-faltantes').innerHTML =
      '<div class="ci-tbar"><span><b>' + esc(l.length) + '</b> insumo' + (l.length === 1 ? '' : 's') + ' en o bajo el mínimo</span>' +
      '<a class="ci-btn fijo" style="margin-left:auto" href="' + API + '/faltantes?formato=csv" download>Exportar CSV</a></div>' +
      '<div class="tabla-w"><table class="ci-tabla"><thead><tr><th>Insumo</th><th>Categoría</th><th class="num">Stock</th><th class="num">Mínimo</th><th class="num">A reponer</th><th>Proveedor</th></tr></thead><tbody>' +
      (l.length ? l.map(function (f) {
        return '<tr class="falta"><td>' + esc(f.nombre) + (f.sin_stock ? ' <span class="ci-pill mal">sin stock</span>' : '') + '</td><td>' + esc(f.categoria) + '</td><td class="num">' +
          esc(num(f.stock)) + ' ' + esc(f.unidad) + '</td><td class="num">' + esc(num(f.stock_minimo)) + '</td><td class="num"><b>' + esc(num(f.a_reponer)) + '</b></td><td>' + esc(f.proveedor) + '</td></tr>';
      }).join('') : '<tr><td colspan="6" class="vacio">No hay faltantes. Todo está sobre el mínimo.</td></tr>') + '</tbody></table></div>';
    var n = $('n-falt');
    n.hidden = !l.length;
    n.textContent = l.length;
  }

  /* ---------- Movimientos ---------- */
  async function pintarMovimientos() {
    var r = await api('/movimientos?limite=200');
    if (!r.ok) { avisar(mensajeError(r), 'mal'); return; }
    var l = r.datos.movimientos || [];
    $('v-movimientos').innerHTML = '<p style="color:var(--muted)">Últimos ' + esc(l.length) + ' movimientos. Un error se corrige con un ajuste, nunca borrando.</p>' +
      '<div class="tabla-w"><table class="ci-tabla"><thead><tr><th>Fecha</th><th>Insumo</th><th>Tipo</th><th class="num">Cantidad</th><th>Lote / OT / motivo</th><th>Quién</th></tr></thead><tbody>' +
      (l.length ? l.map(function (m) {
        var det = [m.lote_proveedor && 'Lote ' + m.lote_proveedor, m.ot && 'OT ' + m.ot, m.motivo].filter(Boolean).join(' · ');
        return '<tr><td>' + esc(String(m.fecha).slice(0, 10)) + '</td><td>' + esc(m.insumo) + '</td><td><span class="ci-pill ' + (m.tipo === 'ingreso' ? 'ok' : m.tipo === 'egreso' ? 'aviso' : 'neutro') + '">' + esc(m.tipo) + '</span></td>' +
          '<td class="num">' + (m.delta > 0 ? '+' : '') + esc(num(m.delta)) + ' ' + esc(m.unidad) + '</td><td>' + esc(det) + '</td><td>' + esc(String(m.autor).split('@')[0]) + '</td></tr>';
      }).join('') : '<tr><td colspan="6" class="vacio">Todavía no hay movimientos.</td></tr>') + '</tbody></table></div>';
  }

  /* ---------- Arranque ---------- */
  async function iniciar() {
    if (!yo.rol) {
      var r = await api('/yo');
      if (r.ok) yo.rol = r.datos.rol;
      else { $('v-escanear').innerHTML = '<p class="vacio">' + esc(mensajeError(r)) + '</p>'; $('v-escanear').hidden = false; return; }
    }
    await cargarCatalogo();
    var v = (location.hash || '').slice(1);
    mostrar(['escanear', 'stock', 'faltantes', 'movimientos'].indexOf(v) >= 0 ? v : 'escanear');
  }
  window.addEventListener('pagehide', detenerCamara);
  iniciar();
})();
