/**
 * La lista del Inventario de Barriles: color tinto/blanco, filtro tipo casillero,
 * orden por encabezado y cinta roja. Puro, sin DOM.
 *
 * Va en .mjs por lo mismo que barriles-consulta.test.mjs: importa un script
 * clásico que se cuelga de globalThis y no tiene tipos.
 */

import { describe, it, expect } from 'vitest';
import '../public/barriles/js/inventario-filtros.js';

const { colorBarril, seleccionDe, coincideCasilleros, filtroCasilleros, siguienteOrden, ordenarFilas,
        aplicarCintaRoja, tieneCintaRoja, motivoCinta } = globalThis;

const fila = (num, extra = {}) =>
  ({ num: String(num), estado: 'LLENO', cap: 225, litros: 225, anio: '', marca: 'NADALIE', uso: '', lote: '', cosecha: '', ...extra });
const nums = arr => arr.map(r => r.num);

describe('colorBarril', () => {
  it('uso para blancos -> Blanco (sin importar mayúsculas)', () => {
    expect(colorBarril(fila(1, { uso: 'BARRICA PARA BLANCOS' }))).toBe('Blanco');
    expect(colorBarril(fila(2, { uso: 'Blanco' }))).toBe('Blanco');
  });
  it('uso tinto -> Tinto, con o sin acento', () => {
    expect(colorBarril(fila(3, { uso: 'BARRICA PARA TINTOS' }))).toBe('Tinto');
    expect(colorBarril(fila(4, { uso: 'Tintó' }))).toBe('Tinto');
  });
  it('tanque de 50 L: no aplica', () => {
    expect(colorBarril(fila(5, { cap: 50 }))).toBe('');
    expect(colorBarril(fila(6, { cap: '50' }))).toBe('');
  });
  it('el uso manda sobre el tanque', () => {
    expect(colorBarril(fila(7, { cap: 50, uso: 'blancos' }))).toBe('Blanco');
  });
  it('uso vacío o raro, barrica: Tinto [SUPUESTO]', () => {
    expect(colorBarril(fila(8))).toBe('Tinto');
    expect(colorBarril(fila(9, { uso: 'ROLL FERMENTOR' }))).toBe('Tinto');
    expect(colorBarril(fila(10, { cap: 500, uso: undefined }))).toBe('Tinto');
  });
  it('sin fila no revienta', () => {
    expect(colorBarril(undefined)).toBe('Tinto');
    expect(colorBarril(null)).toBe('Tinto');
  });
});

describe('filtro de casilleros', () => {
  const INV = [
    fila(1, { estado: 'LLENO', anio: 2020, marca: 'NADALIE', uso: 'BLANCOS' }),
    fila(2, { estado: 'VACIO', anio: 2021, marca: 'SEGUIN MOREAU' }),
    fila(3, { estado: 'MERMO', anio: '', marca: 'NADALIE', cosecha: '2026' }),
    fila(4, { estado: 'LLENO', cap: 50, anio: 2020, marca: 'TANQUE 50' }),
  ];
  it('sin selección no filtra', () => {
    expect(filtroCasilleros(INV, {})).toHaveLength(4);
    expect(filtroCasilleros(INV, { estado: [], marca: [] })).toHaveLength(4);
  });
  it('selección múltiple: OR dentro de la columna', () => {
    expect(nums(filtroCasilleros(INV, { estado: ['LLENO', 'MERMO'] }))).toEqual(['1', '3', '4']);
  });
  it('AND entre columnas', () => {
    expect(nums(filtroCasilleros(INV, { estado: ['LLENO'], anio: ['2020'] }))).toEqual(['1', '4']);
    expect(nums(filtroCasilleros(INV, { estado: ['LLENO'], marca: ['NADALIE'] }))).toEqual(['1']);
  });
  it('por color (derivado) y por año en blanco', () => {
    expect(nums(filtroCasilleros(INV, { color: ['Blanco'] }))).toEqual(['1']);
    expect(nums(filtroCasilleros(INV, { color: [''] }))).toEqual(['4']);
    expect(nums(filtroCasilleros(INV, { anio: [''] }))).toEqual(['3']);
  });
  it('por tipo (capacidad)', () => {
    expect(nums(filtroCasilleros(INV, { cap: ['50'] }))).toEqual(['4']);
  });
  it('compatibilidad: un string viejo es la selección de uno', () => {
    expect(seleccionDe('VACIO')).toEqual(['VACIO']);
    expect(seleccionDe('')).toEqual([]);
    expect(seleccionDe(undefined)).toEqual([]);
    expect(seleccionDe(['a', 2])).toEqual(['a', '2']);
    expect(nums(filtroCasilleros(INV, { estado: 'VACIO' }))).toEqual(['2']);
    expect(nums(filtroCasilleros(INV, { estado: '' }))).toHaveLength(4);
    expect(coincideCasilleros(INV[0], { marca: 'NADALIE' })).toBe(true);
    expect(coincideCasilleros(INV[1], { marca: 'NADALIE' })).toBe(false);
  });
});

describe('orden por encabezado', () => {
  it('alterna asc -> desc -> sin orden, y otra columna arranca asc', () => {
    let o = { col: '', dir: '' };
    o = siguienteOrden(o, 'num');  expect(o).toEqual({ col: 'num', dir: 'asc' });
    o = siguienteOrden(o, 'num');  expect(o).toEqual({ col: 'num', dir: 'desc' });
    o = siguienteOrden(o, 'num');  expect(o).toEqual({ col: '', dir: '' });
    o = siguienteOrden(o, 'num');  expect(o).toEqual({ col: 'num', dir: 'asc' });
    o = siguienteOrden(o, 'anio'); expect(o).toEqual({ col: 'anio', dir: 'asc' });
  });
  it('numérico: 9 va antes que 10 (no alfabético)', () => {
    const f = [fila(10), fila(9), fila(100)];
    expect(nums(ordenarFilas(f, { col: 'num', dir: 'asc' }))).toEqual(['9', '10', '100']);
    expect(nums(ordenarFilas(f, { col: 'num', dir: 'desc' }))).toEqual(['100', '10', '9']);
  });
  it('año: los vacíos van al final, tanto asc como desc', () => {
    const f = [fila(1, { anio: 2022 }), fila(2, { anio: '' }), fila(3, { anio: 2019 }), fila(4, { anio: '' })];
    expect(nums(ordenarFilas(f, { col: 'anio', dir: 'asc' }))).toEqual(['3', '1', '2', '4']);
    expect(nums(ordenarFilas(f, { col: 'anio', dir: 'desc' }))).toEqual(['1', '3', '2', '4']);
  });
  it('litros y capacidad numéricos', () => {
    const f = [fila(1, { litros: 100, cap: 225 }), fila(2, { litros: 20, cap: 50 }), fila(3, { litros: 225, cap: 500 })];
    expect(nums(ordenarFilas(f, { col: 'litros', dir: 'asc' }))).toEqual(['2', '1', '3']);
    expect(nums(ordenarFilas(f, { col: 'cap', dir: 'desc' }))).toEqual(['3', '1', '2']);
  });
  it('alfabético para el resto (con acentos y mayúsculas)', () => {
    const f = [fila(1, { marca: 'seguin' }), fila(2, { marca: 'Nadalie' }), fila(3, { marca: 'Ánfora' })];
    expect(nums(ordenarFilas(f, { col: 'marca', dir: 'asc' }))).toEqual(['3', '2', '1']);
  });
  it('por color usa el color derivado', () => {
    const f = [fila(1, { uso: 'BLANCOS' }), fila(2), fila(3, { cap: 50 })];
    expect(nums(ordenarFilas(f, { col: 'color', dir: 'asc' }))).toEqual(['1', '2', '3']);
  });
  it('sin orden devuelve el mismo orden (copia, no muta)', () => {
    const f = [fila(3), fila(1), fila(2)];
    const r = ordenarFilas(f, { col: '', dir: '' });
    expect(nums(r)).toEqual(['3', '1', '2']);
    expect(r).not.toBe(f);
    ordenarFilas(f, { col: 'num', dir: 'asc' });
    expect(nums(f)).toEqual(['3', '1', '2']);
  });
  it('es estable con valores iguales y acepta { r } con getFila', () => {
    const items = [{ r: fila('a', { anio: 2020 }) }, { r: fila('b', { anio: 2020 }) }, { r: fila('c', { anio: 2019 }) }];
    const out = ordenarFilas(items, { col: 'anio', dir: 'asc' }, x => x.r);
    expect(out.map(x => x.r.num)).toEqual(['c', 'a', 'b']);
  });
});

describe('cinta roja', () => {
  it('marcar guarda motivo, fecha y autor', () => {
    const r = fila(1);
    expect(tieneCintaRoja(r)).toBe(false);
    const res = aplicarCintaRoja(r, { motivo: ' Degustación ', fecha: '2026-11-30', autor: 'Ana' });
    expect(res.ok).toBe(true);
    expect(res.antes).toBeNull();
    expect(r.cinta_roja).toEqual({ motivo: 'Degustación', fecha: '2026-11-30', autor: 'Ana' });
    expect(tieneCintaRoja(r)).toBe(true);
  });
  it('no toca estado, lote ni ts', () => {
    const r = fila(1, { lote: '26277', ts: 5, fecha: '2026-08-01' });
    aplicarCintaRoja(r, { motivo: 'Defecto', fecha: '2026-11-30', autor: 'Ana' });
    expect([r.estado, r.lote, r.ts, r.fecha]).toEqual(['LLENO', '26277', 5, '2026-08-01']);
  });
  it('quitar borra el campo y devuelve lo que había', () => {
    const r = fila(1);
    aplicarCintaRoja(r, { motivo: 'Otro: probar en marzo', fecha: '2026-11-30', autor: 'Ana' });
    const res = aplicarCintaRoja(r, null);
    expect(res.ok).toBe(true);
    expect(res.antes.motivo).toBe('Otro: probar en marzo');
    expect('cinta_roja' in r).toBe(false);
    expect(tieneCintaRoja(r)).toBe(false);
  });
  it('quitar donde no hay no falla', () => {
    expect(aplicarCintaRoja(fila(1), null)).toEqual({ ok: true, antes: null });
  });
  it('marcar sin motivo es un error y no deja nada', () => {
    const r = fila(1);
    expect(aplicarCintaRoja(r, { motivo: '  ' }).error).toBeTruthy();
    expect('cinta_roja' in r).toBe(false);
  });
  it('el texto del motivo une opción y detalle', () => {
    expect(motivoCinta('Degustación', '')).toBe('Degustación');
    expect(motivoCinta('Otro', 'probar en marzo')).toBe('Otro: probar en marzo');
  });
});
