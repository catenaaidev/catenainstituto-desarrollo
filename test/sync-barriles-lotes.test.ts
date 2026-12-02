// Barriles ↔ Lotes: la orden escaneada encuentra su OT en Lotes, y al confirmar
// la OT en Lotes la orden escaneada queda marcada "Lotes" sola.
import { describe, it, expect } from 'vitest';
import { estadoOTEnLotes } from '../src/lotes/motores/barriles-lote';
import { marcarLotesEnEscaneos } from '../src/barriles/desde-ot';

describe('estadoOTEnLotes', () => {
  const datos = { ordenes_trabajo: [
    { id: 'ot-a', ot: '957', estado: 'emitida', plantilla: 'trasiego', lotes: [{ lote: '26236', litros_previstos: 3825, destino: 'T 12' }] },
    { id: 'ot-b', ot: '958', estado: 'ejecutada', confirmada_el: '2026-12-01' },
  ] };
  it('encuentra la OT escrita de otra forma y dice si está pendiente', () => {
    expect(estadoOTEnLotes(datos, 'OT-0957')).toMatchObject({ encontrada: true, pendiente: true, id: 'ot-a', lotes: [{ lote: '26236', litros_previstos: 3825, destino: 'T 12' }] });
    expect(estadoOTEnLotes(datos, '958')).toMatchObject({ encontrada: true, pendiente: false });
    expect(estadoOTEnLotes(datos, '999')).toEqual({ encontrada: false });
    expect(estadoOTEnLotes({}, '')).toEqual({ encontrada: false });
  });
});

describe('marcarLotesEnEscaneos', () => {
  it('marca solo las órdenes de esa OT, una vez', () => {
    const estado = { escaneos: [{ ot: '0957' }, { ot: 'OT 957', marcas: { inventario: true } }, { ot: '958' }] } as any;
    expect(marcarLotesEnEscaneos(estado, '957')).toBe(2);
    expect(estado.escaneos[1].marcas).toEqual({ inventario: true, lotes: true });
    expect(estado.escaneos[2].marcas).toBeUndefined();
    expect(marcarLotesEnEscaneos(estado, '957')).toBe(0);
  });
});

import { aplicarCambiosInventario, deshacerEnInventario } from '../src/barriles/desde-ot';
describe('deshacer una OT de Lotes devuelve los barriles', () => {
  it('vuelve a la foto de antes solo los que nadie tocó después', () => {
    const inv: any[] = [
      { num: '1', cap: 225, estado: 'VACIO', lote: '', litros: 0, fecha: '2026-11-01', ts: 1 },
      { num: '2', cap: 225, estado: 'VACIO', lote: '', litros: 0, fecha: '2026-11-01', ts: 1 },
    ];
    const antes = inv.map((f) => ({ ...f }));
    const ts = 5000;
    const r = aplicarCambiosInventario(inv, [{ num: '1', estado: 'LLENO', lote: '26236' }, { num: '2', estado: 'LLENO', lote: '26236' }] as any, 'x', ts);
    expect(r.aplicadas).toEqual(['1', '2']);
    inv[1].ts = 9999; inv[1].estado = 'MERMO';   // alguien lo tocó después
    const d = deshacerEnInventario(inv, antes, ts);
    expect(d).toEqual({ revertidos: ['1'], quedan: ['2'] });
    expect(inv[0]).toMatchObject({ estado: 'VACIO', lote: '', litros: 0, ts: 1 });
    expect(inv[1].estado).toBe('MERMO');
  });
});
