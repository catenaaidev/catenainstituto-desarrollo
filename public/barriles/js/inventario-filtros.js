/**
 * Lista del Inventario de Barriles: color (tinto/blanco), filtro tipo casillero
 * (selección múltiple, como en Excel), orden por encabezado y cinta roja.
 *
 * Puro: no lee el estado global ni toca el DOM. Se carga como <script> clásico y
 * se cuelga de globalThis, igual que consulta-inv.js. Se testea en
 * test/barriles-inventario-filtros.test.mjs.
 */
(function (raiz) {
  'use strict';

  function txt(v) { return String(v == null ? '' : v).trim(); }
  // minúsculas y sin acentos: "BARRICA PARA BLANCOS" -> "barrica para blancos"
  function plano(v) { return txt(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }

  // ---------------- color ----------------

  // Tinto o Blanco, según el uso del barril. Tanque de 50 L: no aplica ('').
  // [SUPUESTO] El Excel no trae el color: cuando el uso no dice "blanco" ni
  // "tinto" y no es un tanque de 50 L, se da por Tinto. A validar con el equipo.
  function colorBarril(fila) {
    const f = fila || {};
    const uso = plano(f.uso);
    if (uso.includes('blanc')) return 'Blanco';
    if (uso.includes('tint')) return 'Tinto';
    if (Number(f.cap) === 50) return '';
    return 'Tinto';
  }

  // ---------------- filtro tipo casillero ----------------

  // El valor de una fila en una columna filtrable. '' = en blanco.
  function valorColumna(fila, campo) {
    if (campo === 'color') return colorBarril(fila);
    if (campo === 'marca' && /inox/i.test(txt(fila?.marca))) return '-';
    if (campo === 'usoEspecial') {
      const uso = txt(fila?.uso).replace(/\s+/g,' ').toUpperCase();
      return ['BARRICA PARA BLANCOS','ROLL FERMENTOR'].includes(uso) ? uso : '';
    }
    if (campo === 'usos') return txt(fila?.usosBarrica);
    return txt(fila && fila[campo]);
  }

  // Lo que se guardó antes era un string (un solo valor elegido, '' = sin filtro);
  // ahora es una lista. Devuelve siempre una lista; vacía = sin filtro.
  function seleccionDe(valor) {
    if (Array.isArray(valor)) return valor.map(txt);
    if (valor == null) return [];
    const s = txt(valor);
    return s ? [s] : [];
  }

  // ¿La fila pasa todos los casilleros? Se suman con AND entre columnas y con OR
  // dentro de una. filtros: { campo: lista | string viejo }.
  function coincideCasilleros(fila, filtros) {
    for (const campo of Object.keys(filtros || {})) {
      const sel = seleccionDe(filtros[campo]);
      if (sel.length && !sel.includes(valorColumna(fila, campo))) return false;
    }
    return true;
  }

  function filtroCasilleros(filas, filtros) {
    return (filas || []).filter(f => coincideCasilleros(f, filtros));
  }

  // ---------------- orden ----------------

  const COLUMNAS_NUMERICAS = ['num', 'anio', 'litros', 'cap', 'usos', 'cosecha'];

  // Alterna: ascendente -> descendente -> sin orden. Otra columna arranca ascendente.
  function siguienteOrden(orden, col) {
    const o = orden || {};
    if (o.col !== col || !o.dir) return { col, dir: 'asc' };
    if (o.dir === 'asc') return { col, dir: 'desc' };
    return { col: '', dir: '' };
  }

  // Devuelve una lista nueva (no muta). Sin orden, la misma lista en el mismo
  // orden. Los vacíos van siempre al final, sea cual sea la dirección. `getFila`
  // saca la fila de cada elemento (la pantalla trae { r }).
  function ordenarFilas(items, orden, getFila) {
    const lista = (items || []).slice();
    const o = orden || {};
    if (!o.col || (o.dir !== 'asc' && o.dir !== 'desc')) return lista;
    const get = getFila || (x => x);
    const numerica = COLUMNAS_NUMERICAS.includes(o.col);
    const signo = o.dir === 'desc' ? -1 : 1;
    const clave = x => {
      const f = get(x), t = valorColumna(f, o.col);
      if (!t) return { vacio: true };
      if (numerica) {
        const n = Number(t.replace(',', '.'));
        return { vacio: false, n: Number.isFinite(n) ? n : null, t };
      }
      return { vacio: false, n: null, t };
    };
    const comp = (a, b) => a.t.localeCompare(b.t, 'es', { numeric: true, sensitivity: 'base' });
    return lista
      .map((x, i) => ({ x, i, k: clave(x) }))
      .sort((a, b) => {
        if (a.k.vacio || b.k.vacio) {
          if (a.k.vacio && b.k.vacio) return a.i - b.i;
          return a.k.vacio ? 1 : -1;
        }
        let c;
        if (numerica && a.k.n != null && b.k.n != null) c = a.k.n - b.k.n;
        else if (numerica && (a.k.n == null) !== (b.k.n == null)) return a.k.n == null ? 1 : -1;
        else c = comp(a.k, b.k);
        return c ? c * signo : a.i - b.i;
      })
      .map(e => e.x);
  }

  // ---------------- cinta roja ----------------

  const MOTIVOS_CINTA = ['Degustación', 'Defecto', 'Otro'];

  function tieneCintaRoja(fila) {
    const c = fila && fila.cinta_roja;
    return !!(c && typeof c === 'object');
  }

  // El texto del motivo: "Degustación", o "Otro: detalle".
  function motivoCinta(opcion, detalle) {
    const o = txt(opcion), d = txt(detalle);
    if (!o) return d;
    return d ? `${o}: ${d}` : o;
  }

  // Marca o quita la cinta roja de una fila (muta la fila, como escribirFila).
  // datos = { motivo, fecha, autor } marca; null/undefined quita. No toca
  // estado, lote ni ts: la cinta es un dato de la ficha, como la marca (así la
  // fusión campo por campo de fusionarFilaInv la respeta, y planDeshacer no se
  // entera). Devuelve { ok:true, antes } o { error }.
  function aplicarCintaRoja(fila, datos) {
    if (!fila) return { error: 'No hay barril.' };
    const antes = tieneCintaRoja(fila) ? { ...fila.cinta_roja } : null;
    if (datos == null) { delete fila.cinta_roja; return { ok: true, antes }; }
    const motivo = txt(datos.motivo);
    if (!motivo) return { error: 'La cinta roja necesita un motivo.' };
    fila.cinta_roja = { motivo, fecha: txt(datos.fecha), autor: txt(datos.autor) };
    return { ok: true, antes };
  }

  raiz.colorBarril = colorBarril;
  raiz.valorColumna = valorColumna;
  raiz.seleccionDe = seleccionDe;
  raiz.coincideCasilleros = coincideCasilleros;
  raiz.filtroCasilleros = filtroCasilleros;
  raiz.siguienteOrden = siguienteOrden;
  raiz.ordenarFilas = ordenarFilas;
  raiz.MOTIVOS_CINTA = MOTIVOS_CINTA;
  raiz.tieneCintaRoja = tieneCintaRoja;
  raiz.motivoCinta = motivoCinta;
  raiz.aplicarCintaRoja = aplicarCintaRoja;
})(typeof globalThis !== 'undefined' ? globalThis : window);
