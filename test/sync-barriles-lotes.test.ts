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
