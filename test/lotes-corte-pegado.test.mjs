import { describe, it, expect } from 'vitest';
import { parsearCorte, numeroPegado } from '../public/lotes/js/corte-pegado.js';

const LOTES = [{ lote: 26217, litros_actuales: 1000 }, { lote: '26218' }, { lote: 26219, litros_actuales: 500 }];
const PADRON = [{ num: 'E 175', activa: true }, { num: 'E 12' }];

describe('numeroPegado', () => {
  it('coma, punto y miles', () => {
    expect(numeroPegado('1500,5')).toBe(1500.5);
    expect(numeroPegado('1500.5')).toBe(1500.5);
    expect(numeroPegado('1.500,5')).toBe(1500.5);
    expect(numeroPegado('1.500')).toBe(1500);      // miles de Excel en español
    expect(numeroPegado('12.500')).toBe(12500);
    expect(numeroPegado('1.5')).toBe(1.5);         // decimal con punto
    expect(numeroPegado('850,25')).toBe(850.25);
    expect(numeroPegado('1,500.5')).toBe(1500.5);
    expect(numeroPegado('abc')).toBeNaN();
  });
});

describe('parsearCorte', () => {
  it('tab con encabezado y vasija', () => {
    const r = parsearCorte('Lote\tLitros\tVasija\n26217\t300\tE 175\n26218\t200,5\t', LOTES, PADRON);
    expect(r.errores).toEqual([]);
    expect(r.filas.map(f => [f.lote, f.litros, f.vasija])).toEqual([['26217', 300, 'E 175'], ['26218', 200.5, '']]);
    expect(r.total).toBe(500.5);
  });
  it('punto y coma sin encabezado, por posicion', () => {
    const r = parsearCorte('26217;300,5;E 12\n26218;100', LOTES, PADRON);
    expect(r.errores).toEqual([]);
    expect(r.total).toBe(400.5);
    expect(r.filas[0].vasija).toBe('E 12');
  });
  it('coma como separador', () => {
    const r = parsearCorte('lote,litros\n26217,300\n26218,150.5', LOTES, PADRON);
    expect(r.errores).toEqual([]);
    expect(r.total).toBe(450.5);
  });
  it('encabezado con columnas en otro orden', () => {
    const r = parsearCorte('Litros;Tanque;Lote\n300;E 175;26217', LOTES, PADRON);
    expect(r.filas[0]).toMatchObject({ lote: '26217', litros: 300, vasija: 'E 175', ok: true });
  });
  it('ignora vacias y TOTAL', () => {
    const r = parsearCorte('26217\t300\n\n   \t\nTOTAL\t300\n', LOTES, PADRON);
    expect(r.filas).toHaveLength(1);
    expect(r.errores).toEqual([]);
  });
  it('lote inexistente', () => {
    const r = parsearCorte('99999\t10', LOTES, PADRON);
    expect(r.filas[0].ok).toBe(false);
    expect(r.errores[0]).toMatch(/Fila 1.*no existe/);
    expect(r.total).toBe(0);
  });
  it('litros invalidos y cero', () => {
    const r = parsearCorte('26217\tmucho\n26218\t0\n26219\t', LOTES, PADRON);
    expect(r.filas.every(f => !f.ok)).toBe(true);
    expect(r.errores).toHaveLength(3);
  });
  it('mayor al disponible; sin disponible solo > 0', () => {
    const r = parsearCorte('26217\t1001\n26218\t99999\n26219\t500', LOTES, PADRON);
    expect(r.filas.map(f => f.ok)).toEqual([false, true, true]);
    expect(r.errores[0]).toMatch(/disponibles/);
  });
  it('vasija desconocida', () => {
    const r = parsearCorte('26217\t10\tZZ 9', LOTES, PADRON);
    expect(r.filas[0].ok).toBe(false);
    expect(r.errores[0]).toMatch(/padrón/);
  });
  it('lote repetido y encabezado incompleto', () => {
    expect(parsearCorte('26217\t10\n26217\t20', LOTES, PADRON).filas[1].ok).toBe(false);
    expect(parsearCorte('lote\n26217', LOTES, PADRON).errores[0]).toMatch(/litros/);
  });
});
