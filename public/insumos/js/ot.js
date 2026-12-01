/**
 * Reglas puras de Insumos (sin DOM) para el diálogo de egreso:
 *  - la OT se sugiere desde la lista de órdenes (GET /ordenes/api/lista) y, si
 *    no figura, se pide confirmación al guardar;
 *  - hayDatosSinGuardar: cerrar un diálogo con lo tipeado pide confirmación.
 *
 * La clave de OT es la misma regla que public/barriles/js/escaner-reglas.js
 * (otClave): "OT-0617", "ot 617" y "617" son la misma OT. Está repetida a
 * propósito: Insumos no carga archivos de Barriles.
 * Script clásico colgado de globalThis (test/insumos-ot.test.mjs).
 */
(function (raiz) {
  'use strict';

  function txt(v) { return String(v == null ? '' : v).trim(); }

  function otClave(v) {
    var s = txt(v).toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^OT/, '');
    if (/^\d+$/.test(s)) s = s.replace(/^0+(?=\d)/, '');
    return s;
  }

  // ordenes: lista de { numero, estado } o null si no se pudo consultar.
  function otValidar(texto, ordenes) {
    var k = otClave(texto);
    if (!k) return { estado: 'vacia' };
    if (!Array.isArray(ordenes)) return { estado: 'sin-lista' };
    var orden = ordenes.filter(function (o) { return otClave(o && o.numero) === k; })[0];
    return orden ? { estado: 'ok', orden: orden } : { estado: 'desconocida' };
  }

  // Con lista y OT inexistente, sí. Sin lista (sin acceso o sin red) no se frena.
  function otPideConfirmar(texto, ordenes) { return otValidar(texto, ordenes).estado === 'desconocida'; }

  // Las que se ofrecen: pendientes, sin repetir número.
  function otSugerencias(ordenes) {
    if (!Array.isArray(ordenes)) return [];
    var vistos = {}, out = [];
    ordenes.forEach(function (o) {
      if (!o || txt(o.estado) !== 'pendiente') return;
      var k = otClave(o.numero);
      if (!k || vistos[k]) return;
      vistos[k] = true;
      out.push(o);
    });
    return out;
  }

  // inicial / actual: { campo: valor }. Un campo que no estaba al abrir cuenta si trae algo.
  function hayDatosSinGuardar(inicial, actual) {
    var a = inicial || {}, b = actual || {};
    return Object.keys(b).some(function (k) { return txt(b[k]) !== txt(a[k]); }) ||
      Object.keys(a).some(function (k) { return !(k in b) && txt(a[k]) !== ''; });
  }

  raiz.InsumosOT = { otClave: otClave, otValidar: otValidar, otPideConfirmar: otPideConfirmar, otSugerencias: otSugerencias, hayDatosSinGuardar: hayDatosSinGuardar };
})(typeof globalThis !== 'undefined' ? globalThis : window);
