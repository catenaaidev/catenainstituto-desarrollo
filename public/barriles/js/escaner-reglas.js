/**
 * Reglas puras del Escáner y los Rótulos de Barriles (sin DOM), para poder
 * testearlas con el código real y no con una copia:
 *
 *  - escPlanCambioModo: qué hacer al tocar Llenado/Vaciado con barricas ya cargadas.
 *  - otClave / otValidar / otSugerencias: la OT se elige de la lista de OT del
 *    taller (GET /ordenes/api/lista) y se valida al guardar.
 *  - rotPlanImpresion: no se imprime mientras falte saber de qué color es la etiqueta.
 *
 * Script clásico colgado de globalThis (igual que orden-editable.js).
 */
(function (raiz) {
  'use strict';

  function txt(v) { return String(v == null ? '' : v).trim(); }

  // ---------- cambio de modo (Llenado ↔ Vaciado) ----------
  // sesion: { tipo, codigos[] } · etiquetas: { llenado: 'Llenado', ... } (sin ícono)
  // → { accion: 'nada' | 'aplicar' | 'confirmar', texto?, si? }
  function escPlanCambioModo(sesion, nuevo, etiquetas) {
    const et = etiquetas || {};
    const nombre = (t) => et[t] || t;
    const actual = sesion && sesion.tipo;
    const n = sesion && sesion.codigos ? sesion.codigos.length : 0;
    if (actual === nuevo) return { accion: 'nada' };
    if (!actual || n === 0) return { accion: 'aplicar' };
    return {
      accion: 'confirmar',
      titulo: 'Cambiar de operación',
      texto: 'Tenés ' + n + (n === 1 ? ' barrica cargada' : ' barricas cargadas') + ' como ' + nombre(actual) +
        ': ¿' + (n === 1 ? 'pasarla' : 'pasarlas') + ' a ' + nombre(nuevo) + '?',
      si: 'Pasar a ' + nombre(nuevo),
      no: 'Seguir con ' + nombre(actual),
    };
  }

  // ---------- OT ----------
  // "OT-0617", "ot 617" y "617" son la misma OT. Letras y números sueltos
  // (p. ej. "A-12") se comparan tal cual, sin mayúsculas ni separadores.
  function otClave(v) {
    let s = txt(v).toUpperCase().replace(/[^A-Z0-9]/g, '');
    s = s.replace(/^OT/, '');
    if (/^\d+$/.test(s)) s = s.replace(/^0+(?=\d)/, '');
    return s;
  }

  // ordenes: lista de { numero, estado, ... } o null si no se pudo consultar.
  // → { estado: 'vacia' | 'sin-lista' | 'ok' | 'desconocida', orden? }
  function otValidar(texto, ordenes) {
    const k = otClave(texto);
    if (!k) return { estado: 'vacia' };
    if (!Array.isArray(ordenes)) return { estado: 'sin-lista' };
    const orden = ordenes.find((o) => otClave(o && o.numero) === k);
    return orden ? { estado: 'ok', orden } : { estado: 'desconocida' };
  }

  // Las que se ofrecen para elegir: las pendientes, sin repetir número.
  function otSugerencias(ordenes) {
    if (!Array.isArray(ordenes)) return [];
    const vistos = new Set();
    const out = [];
    for (const o of ordenes) {
      if (!o || txt(o.estado) !== 'pendiente') continue;
      const k = otClave(o.numero);
      if (!k || vistos.has(k)) continue;
      vistos.add(k);
      out.push(o);
    }
    return out;
  }

  // Qué decirle al operario sobre la OT que tipeó/eligió (texto plano).
  function otAviso(validacion) {
    switch (validacion.estado) {
      case 'desconocida': return 'OT no encontrada entre las órdenes pendientes. Revisá el número.';
      case 'sin-lista': return 'OT no encontrada: no pude consultar la lista de órdenes. Revisá bien el número.';
      default: return '';
    }
  }

  // Al guardar: ¿hay que pedir confirmación explícita por la OT?
  // Con lista y OT inexistente sí. Sin lista (usuario sin acceso) no: el aviso
  // ya está a la vista y pedirlo en cada orden trabaría a quien nunca puede validar.
  function otPideConfirmar(validacion) { return validacion.estado === 'desconocida'; }

  // ---------- rótulos ----------
  // info: { lote, estado: 'buscando'|'ok'|'no'|'error', organico } ·
  // eleccion: { lote, color: 'verde'|'blanca' } cuando la persona eligió a mano.
  // → { puede, motivo?, color? }
  function rotPlanImpresion(lote, info, eleccion) {
    const l = txt(lote);
    if (!l) return { puede: false, motivo: 'Escribí el lote.' };
    const i = info && txt(info.lote) === l ? info : null;
    if (i && i.estado === 'ok') return { puede: true, color: i.organico ? 'verde' : 'blanca' };
    if (!i || i.estado === 'buscando') return { puede: false, motivo: 'Esperá: todavía estoy buscando el lote en Lotes.' };
    const e = eleccion && txt(eleccion.lote) === l && (eleccion.color === 'verde' || eleccion.color === 'blanca') ? eleccion : null;
    if (e) return { puede: true, color: e.color };
    return {
      puede: false,
      motivo: 'No se puede imprimir todavía: falta elegir el color de la etiqueta. ' +
        'Tocá "Verde (orgánico)" o "Blanca (convencional)" arriba del rótulo.',
    };
  }

  raiz.escPlanCambioModo = escPlanCambioModo;
  raiz.otClave = otClave;
  raiz.otValidar = otValidar;
  raiz.otSugerencias = otSugerencias;
  raiz.otAviso = otAviso;
  raiz.otPideConfirmar = otPideConfirmar;
  raiz.rotPlanImpresion = rotPlanImpresion;
})(typeof globalThis !== 'undefined' ? globalThis : window);
