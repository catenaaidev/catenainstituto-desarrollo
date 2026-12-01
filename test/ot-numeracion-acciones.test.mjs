/* Pedidos del equipo (Alta): (A) un borrador de OT no ocupa numero, el definitivo
 * se toma al guardar/emitir; (B) toda OT no ejecutada lleva Editar y Eliminar. */
import { describe, it, expect } from 'vitest';
import { numerosWeb, siguienteNumero, numeroAlGuardar } from '../public/lotes/js/numero-ot.js';
import { numerosWebPrensas } from '../public/prensas/js/hojas-prensas.js';
import { resumenBorrador as resumirBorrador } from '../public/lotes/js/ot-borrador.js';
import { accionesOT, accionesOrden } from '../public/lotes/js/ot-acciones.js';
import { htmlCabeceraOrden } from '../public/lotes/js/orden-guardada-cabecera.js';
import { puedeEditarEnOrdenes } from '../public/ordenes/js/lista.js';
import { pedirEditarOrden, tomarEditarOrden } from '../public/lotes/js/orden-correccion-guardada.js';

const memoria = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }; };

describe('A. un borrador no ocupa numero', () => {
  const docConBorradores = {
    movimientos: [{ ot: '0940', estado: 'ejecutado' }, { ot: '0999', estado: 'borrador' }],
    ordenes_trabajo: [{ ot: '0941', estado: 'pendiente' }, { ot: '0998', estado: 'Borrador' }],
    ordenes_correccion: [{ numero: 'B240', estado: 'pendiente' }, { numero: 'B299', estado: 'borrador' }],
    ordenes_hojas: [
      { ot: '0942', tipo: 'muestras', estado: 'pendiente' }, { ot: '0997', tipo: 'micro', estado: 'borrador' },
      { ot: 'B241', tipo: 'agregados', estado: 'pendiente' }, { ot: 'B298', tipo: 'agregados', estado: ' BORRADOR ' },
    ],
  };
  it('numerosWeb ignora los borradores de toda coleccion (principal y B)', () => {
    expect(numerosWeb(docConBorradores, 'principal').sort()).toEqual([940, 941, 942]);
    expect(numerosWeb(docConBorradores, 'B').sort()).toEqual([240, 241]);
  });
  it('Prensas: una hoja en borrador tampoco reserva numero', () => {
    const d = { ordenes_hojas: [{ ot: '0950', tipo: 'prensas-muestras', estado: 'pendiente' }, { ot: '0990', tipo: 'prensas-muestras', estado: 'borrador' }] };
    expect(numerosWebPrensas(d, 'principal')).toEqual([950]);
  });
  it('el siguiente numero ignora lo que ocupo un borrador', () => {
    expect(siguienteNumero({ web: numerosWeb(docConBorradores, 'principal') }, 'principal')).toBe('0943');
    expect(siguienteNumero({ web: numerosWeb(docConBorradores, 'B') }, 'B')).toBe('B242');
  });
  it('dos emisiones seguidas dan correlativos', () => {
    const web = [940];
    const a = numeroAlGuardar({ numero: '0941', tocado: false, web }, 'principal');
    expect(a).toMatchObject({ numero: '0941', reasignado: false });
    const b = numeroAlGuardar({ numero: '0941', tocado: false, web: [...web, 941] }, 'principal');
    expect(b).toMatchObject({ numero: '0942', reasignado: true, anterior: '0941' });
  });
  it('un borrador cuyo numero fue tomado se reasigna al siguiente libre', () => {
    const r = numeroAlGuardar({ numero: '0941', tocado: true, web: [940, 941, 942] }, 'principal');
    expect(r).toEqual({ numero: '0943', reasignado: true, anterior: '0941' });
    const rB = numeroAlGuardar({ numero: 'B241', tocado: false, web: [240, 241] }, 'B');
    expect(rB).toMatchObject({ numero: 'B242', reasignado: true });
  });
  it('tambien se reasigna si el numero esta en la carpeta de OneDrive', () => {
    const nombres = ['0941 Trasiego.pdf'];
    expect(numeroAlGuardar({ numero: '941', tocado: true, nombres, web: [] }, 'principal'))
      .toMatchObject({ numero: '0942', reasignado: true });
  });
  it('un numero escrito a mano y libre se respeta; uno sin tocar toma el siguiente', () => {
    expect(numeroAlGuardar({ numero: '0950', tocado: true, web: [940] }, 'principal'))
      .toEqual({ numero: '0950', reasignado: false, anterior: '0950' });
    expect(numeroAlGuardar({ numero: '0950', tocado: false, web: [940] }, 'principal'))
      .toMatchObject({ numero: '0941' });
  });
  it('sin numero (borrador vacio) toma el siguiente sin avisar reasignacion', () => {
    expect(numeroAlGuardar({ numero: '', tocado: false, web: [10] }, 'principal'))
      .toMatchObject({ numero: '0011', reasignado: false });
  });
  it('en pantalla el numero del borrador se muestra como provisorio', () => {
    expect(resumirBorrador({ tipo: 'emitir', cab: { numero: '0951' }, lotes: [] })).toContain('(provisorio)');
  });
});

describe('B. Editar y Eliminar en toda OT no ejecutada', () => {
  it('OT de movimientos / muestras', () => {
    expect(accionesOT({ ejecutada: false })).toEqual({ editar: true, eliminar: true });
    expect(accionesOT({ ejecutada: false, sinMovimientos: true, aplicada: true })).toEqual({ editar: true, eliminar: true });
    expect(accionesOT({ ejecutada: false, aplicada: true })).toEqual({ editar: true, eliminar: false });
    expect(accionesOT({ ejecutada: true })).toEqual({ editar: false, eliminar: false });
  });
  it('orden de correccion / hojas: solo la pendiente', () => {
    expect(accionesOrden('pendiente')).toEqual({ editar: true, eliminar: true });
    expect(accionesOrden('pendiente', { puedeEditar: false })).toEqual({ editar: false, eliminar: false });
    for (const e of ['ejecutada', 'anulada']) expect(accionesOrden(e)).toEqual({ editar: false, eliminar: false });
  });
  it('cabecera de hoja guardada: pendiente con Editar y Eliminar; ejecutada sin ninguno', () => {
    const o = { id: 'oh-1', tipo: 'agregados', ot: 'B241', fecha: '2026-11-04', estado: 'pendiente', anulada: null };
    const p = htmlCabeceraOrden(o, { puedeEditar: true });
    expect(p).toContain('data-oha="editar"');
    expect(p).toContain('Anular orden');
    expect(p).toContain('oh-sep');
    expect(p.indexOf('data-oha="anular"')).toBeGreaterThan(p.indexOf('data-oha="ejecutar"') + 200);
    const e = htmlCabeceraOrden({ ...o, estado: 'ejecutada', ejecutada_por: 'Ana', ejecutada_el: '2026-11-05' }, { puedeEditar: true });
    expect(e).not.toContain('data-oha="editar"');
    expect(e).not.toContain('Anular orden');
  });
  it('Ordenes: enlace Editar solo en pendientes (no ejecutadas, anuladas ni guia)', () => {
    expect(puedeEditarEnOrdenes({ modulo: 'lotes', estado: 'pendiente' })).toBe(true);
    expect(puedeEditarEnOrdenes({ modulo: 'prensas', estado: 'pendiente' })).toBe(true);
    expect(puedeEditarEnOrdenes({ modulo: 'lotes', estado: 'ejecutada' })).toBe(false);
    expect(puedeEditarEnOrdenes({ modulo: 'lotes', estado: 'anulada' })).toBe(false);
    expect(puedeEditarEnOrdenes({ modulo: 'guia', estado: 'pendiente' })).toBe(false);
  });
  it('editar una orden de correccion: el N° viaja una sola vez por sessionStorage', () => {
    const s = memoria();
    expect(tomarEditarOrden(s)).toBe('');
    expect(pedirEditarOrden(s, ' B241 ')).toBe(true);
    expect(tomarEditarOrden(s)).toBe('B241'
);
    expect(tomarEditarOrden(s)).toBe('');
  });
});
