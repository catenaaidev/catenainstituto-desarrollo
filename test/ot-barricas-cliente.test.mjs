import { describe, it, expect } from 'vitest';
import { cambiosBarricas, compararConInventario, textoResultado } from '../public/lotes/js/ot-barricas.js';

const esc = [
  { tipo: 'vaciado', lote: '26217', fecha: '2026-11-20', barriles: [{ num: '1', cap: 225 }, { num: '2', cap: 225 }] },
  { tipo: 'llenado', lote: '26300', fecha: '2026-11-21', barriles: [{ num: '3', cap: 225 }, { num: '4', cap: 50 }] },
];

describe('cambiosBarricas', () => {
  it('vaciados -> VACIO, llenados -> LLENO con el lote del escaneo', () => {
    const c = cambiosBarricas(esc, [], null);
    expect(c.find(x => x.num === '1')).toEqual({ num: '1', estado: 'VACIO', fecha: '2026-11-20' });
    expect(c.find(x => x.num === '3')).toEqual({ num: '3', estado: 'LLENO', fecha: '2026-11-21', lote: '26300' });
    expect(c).toHaveLength(4);
  });
  it('solo los lotes que se aplican', () => {
    const c = cambiosBarricas(esc, [], new Set(['26300']));
    expect(c.map(x => x.num)).toEqual(['3', '4']);
  });
  it('una merma gana sobre el llenado de la misma barrica', () => {
    const c = cambiosBarricas(esc, [{ mermas_nuevas: [{ barril: '3', lote: '26300', litros: 200 }] }], null);
    expect(c.find(x => x.num === '3')).toMatchObject({ estado: 'MERMO', lote: '26300', litros: 200 });
  });
  it('sin escaneos ni mermas no hay cambios (OT solo de tanques)', () => {
    expect(cambiosBarricas([], [{ mermas_nuevas: [] }], null)).toEqual([]);
  });
});

describe('compararConInventario', () => {
  it('marca cambia / igual / inexistente', () => {
    const cs = cambiosBarricas(esc, [], null);
    const r = compararConInventario(cs, {
      1: { estado: 'LLENO', lote: '26217' }, 2: { estado: 'VACIO', lote: '' }, 3: null, 4: { estado: 'VACIO' },
    });
    const por = Object.fromEntries(r.map(x => [x.num, x.estadoCmp]));
    expect(por).toEqual({ 1: 'cambia', 2: 'igual', 3: 'inexistente', 4: 'cambia' });
  });
});

describe('textoResultado', () => {
  it('cuenta aplicadas y avisa inexistentes', () => {
    expect(textoResultado({ aplicadas: ['1', '2'], sinCambio: ['3'], inexistentes: ['9'], viejas: [] }))
      .toBe('Inventario actualizado: 2 barricas · 1 ya estaban así · no figuran en el Inventario: 9');
  });
});
