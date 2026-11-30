/** Exportación a Excel con formato de tabla (shared/exportar.js): núcleo puro y armado del libro. */
import { describe, it, expect } from 'vitest';
import '../public/shared/exportar.js';
const N = globalThis.CIW_EXPORTAR_NUCLEO;

describe('exportar: funciones globales', () => {
  it('expone el asistente, la selección y las de siempre', () => {
    for (const k of ['CIW_EXPORTAR_ASISTENTE', 'CIW_EXPORTAR_SELECCION', 'CIW_EXPORTAR', 'CIW_EXPORTAR_HOJAS'])
      expect(typeof globalThis[k]).toBe('function');
  });
});

describe('fechas', () => {
  it('entiende ISO (con hora) y DD/MM/AAAA', () => {
    expect(N.normalizarFecha('2026-11-30T12:00:00Z')).toBe('2026-11-30');
    expect(N.normalizarFecha('3/2/2026')).toBe('2026-02-03');
    expect(N.normalizarFecha('')).toBeNull();
    expect(N.normalizarFecha('mañana')).toBeNull();
  });
  const filas = [{ f: '2026-10-01' }, { f: '2026-11-15' }, { f: '15/12/2026' }, { f: '' }, { f: 'x' }];
  it('sin rango pasan todas, también las sin fecha', () => {
    expect(N.filtrarPorFecha(filas, 'f', '', '')).toHaveLength(5);
    expect(N.filtrarPorFecha(filas, null, '2026-11-01', '')).toHaveLength(5);
  });
  it('con rango: desde, hasta o ambos; las sin fecha quedan afuera', () => {
    expect(N.filtrarPorFecha(filas, 'f', '2026-11-01', '').map(f => f.f)).toEqual(['2026-11-15', '15/12/2026']);
    expect(N.filtrarPorFecha(filas, 'f', '', '2026-11-15').map(f => f.f)).toEqual(['2026-10-01', '2026-11-15']);
    expect(N.filtrarPorFecha(filas, 'f', '2026-11-15', '2026-11-15')).toHaveLength(1);
  });
});

describe('nombres y anchos', () => {
  it('hoja: sin caracteres prohibidos, hasta 31 y sin repetir', () => {
    const u = {};
    expect(N.nombreHojaSeguro('Lotes/Análisis: [1]', u)).toBe('Lotes Análisis 1');
    expect(N.nombreHojaSeguro('lotes análisis 1', u)).toBe('lotes análisis 1 2');
    expect(N.nombreHojaSeguro('x'.repeat(40), {})).toHaveLength(31);
  });
  it('tabla: identificador válido y único', () => {
    const u = {};
    expect(N.nombreTablaSeguro('Análisis 2026', u)).toBe('T_Analisis_2026');
    expect(N.nombreTablaSeguro('Análisis 2026', u)).toBe('T_Analisis_2026_2');
  });
  it('títulos repetidos se desambiguan (Excel no admite columnas de tabla con el mismo nombre)', () => {
    expect(N.titulosUnicos(['Lote', 'Lote', '', 'lote'])).toEqual(['Lote', 'Lote (2)', 'Columna', 'lote (3)']);
  });
  it('ancho: entre 8 y 50, según lo más largo', () => {
    expect(N.anchoColumna('A', ['x'])).toBe(8);
    expect(N.anchoColumna('Fecha de análisis', ['2026-11-30'])).toBe(22);
    expect(N.anchoColumna('T', ['x'.repeat(200)])).toBe(50);
  });
});

describe('plan de exportación', () => {
  const config = { archivo: 'x.xlsx', secciones: [
    { id: 'LOTES', nombre: 'Lotes', columnas: [['lote', 'Lote'], ['litros', 'Litros'], ['dia', 'Día']], campoFecha: 'dia',
      filas: [{ lote: '1', litros: 100, dia: '2026-10-01' }, { lote: '2', litros: 200, dia: '2026-11-20' }] },
    { id: 'ANALISIS', nombre: 'Análisis', columnas: [['lote', 'Lote'], ['ph', 'PH']], filas: [{ lote: '1', ph: 3.6 }] },
  ] };
  it('sin selección, todo', () => {
    const p = N.planDeExportacion(config);
    expect(p.map(h => h.nombre)).toEqual(['Lotes', 'Análisis']);
    expect(p[0].filas).toEqual([['1', 100, '2026-10-01'], ['2', 200, '2026-11-20']]);
  });
  it('elegir hojas y columnas', () => {
    const p = N.planDeExportacion(config, { secciones: { LOTES: { activa: true, columnas: ['lote', 'dia'] }, ANALISIS: { activa: false, columnas: ['lote'] } } });
    expect(p).toHaveLength(1);
    expect(p[0].titulos).toEqual(['Lote', 'Día']);
    expect(p[0].filas[0]).toEqual(['1', '2026-10-01']);
  });
  it('rango de fechas: filtra la hoja con fecha y deja la que no tiene', () => {
    const p = N.planDeExportacion(config, { secciones: { LOTES: { activa: true, columnas: ['lote', 'dia'] }, ANALISIS: { activa: true, columnas: ['lote', 'ph'] } }, desde: '2026-11-01' });
    expect(p[0].filas).toEqual([['2', '2026-11-20']]);
    expect(p[1].filas).toHaveLength(1);
  });
  it('una hoja sin columnas elegidas no sale; si no queda ninguna, plan vacío', () => {
    expect(N.planDeExportacion(config, { secciones: { LOTES: { activa: true, columnas: [] }, ANALISIS: { activa: false, columnas: [] } } })).toEqual([]);
  });
  it('los objetos se guardan como texto y los vacíos como ""', () => {
    const p = N.planDeExportacion({ secciones: [{ id: 'a', nombre: 'A', columnas: [['o', 'O'], ['n', 'N']], filas: [{ o: { a: 1 } }] }] });
    expect(p[0].filas).toEqual([['{"a":1}', '']]);
  });
  it('Prensas y Lotes: las columnas de siempre y el campo de fecha de cada hoja', () => {
    const c = N.configDeModulo('lotes', { lotes: [{ lote: 'a' }], analisis: [], movimientos: [] });
    expect(c.secciones.map(s => s.id)).toEqual(['LOTES', 'ANALISIS', 'MOVIMIENTOS']);
    expect(c.secciones.map(s => s.campoFecha)).toEqual(['fecha_ingreso', 'fecha_analisis', 'fecha']);
    expect(c.archivo).toMatch(/^Lotes CIW \(export \d{4}-\d{2}-\d{2}\)\.xlsx$/);
    expect(N.configDeModulo('prensas', {}).archivo).toMatch(/^Lotes prensas/);
    expect(N.configDeModulo('barriles', {})).toBeNull();
  });
});

describe('libro con formato de tabla (ExcelJS simulado)', () => {
  function falso() {
    const hojas = [];
    class Workbook {
      addWorksheet(nombre, op) {
        const ws = { nombre, op, tablas: [], anchos: {}, addTable(t) { this.tablas.push(t); },
          getColumn(i) { const c = {}; Object.defineProperty(c, 'width', { set: v => { ws.anchos[i] = v; } }); return c; } };
        hojas.push(ws); return ws;
      }
    }
    return { ExcelJS: { Workbook }, hojas };
  }
  it('una tabla por hoja: estilo, autofiltro, encabezado fijo y anchos', () => {
    const { ExcelJS, hojas } = falso();
    N.armarLibro(ExcelJS, [{ nombre: 'Lotes', titulos: ['Lote', 'Variedad'], claves: ['l', 'v'], filas: [['1', 'Malbec']] }]);
    expect(hojas).toHaveLength(1);
    expect(hojas[0].op.views).toEqual([{ state: 'frozen', ySplit: 1 }]);
    const t = hojas[0].tablas[0];
    expect(t.name).toBe('T_Lotes');
    expect(t.ref).toBe('A1');
    expect(t.headerRow).toBe(true);
    expect(t.style.theme).toMatch(/^TableStyle/);
    expect(t.style.showRowStripes).toBe(true);
    expect(t.columns).toEqual([{ name: 'Lote', filterButton: true }, { name: 'Variedad', filterButton: true }]);
    expect(t.rows).toEqual([['1', 'Malbec']]);
    expect(hojas[0].anchos[1]).toBeGreaterThanOrEqual(8);
    expect(hojas[0].anchos[2]).toBeGreaterThanOrEqual(8);
  });
  it('una hoja sin filas lleva una fila vacía (una tabla de Excel necesita una)', () => {
    const { ExcelJS, hojas } = falso();
    N.armarLibro(ExcelJS, [{ nombre: 'Vacía', titulos: ['A', 'B'], claves: ['a', 'b'], filas: [] }]);
    expect(hojas[0].tablas[0].rows).toEqual([['', '']]);
  });
});
