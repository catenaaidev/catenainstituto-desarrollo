import { describe, it, expect } from 'vitest';
import { movimientosPorLotePrensa, urlOT } from '../public/prensas/js/movimientos-lotes.js';

const prensa = [{ lote: 25701, id_origen: 'A1' }, { lote: 25702, id_origen: 'B2' }];
const lotes = { lotes: [{ lote: '25701' }, { lote: '25702' }], ordenes_trabajo: [
  { id: 'ot1', ot: '0900', fecha: '2026-10-01', plantilla: 'traslado', estado: 'ejecutado', lotes: [{ lote: '25701', litros_previstos: 800 }] },
  { id: 'ot2', ot: '0901', fecha: '2026-10-05', plantilla: 'traslado', estado: 'pendiente',
    lotes: [{ lote: '26100', id_texto: 'B2', destinos_extra: [{ lote: '25701', litros: 100 }] }] },
  { id: 'ot3', ot: '0902', fecha: '2026-10-06', sin_movimientos: true, lotes: [{ lote: '25701' }] },
  { id: 'ot4', ot: '0903', fecha: '2026-10-07', lote_corte: { lote: '25701' }, lotes: [] },
] };

describe('movimientos desde Lotes', () => {
  const m = movimientosPorLotePrensa(prensa, lotes);
  it('cruza por número de lote exacto: confirmado', () => {
    const o1 = m.get('25701').find(x => x.ot_id === 'ot1');
    expect(o1).toMatchObject({ rol: 'origen', certeza: 'confirmado', estado: 'ejecutada', litros: 800, numero: '0900' });
  });
  it('destino extra y lote de corte se reconocen', () => {
    const l = m.get('25701');
    expect(l.find(x => x.ot_id === 'ot2').rol).toBe('destino');
    expect(l.find(x => x.ot_id === 'ot2').estado).toBe('pendiente');
    expect(l.find(x => x.ot_id === 'ot4').rol).toBe('corte');
  });
  it('las OT de muestras (sin movimientos) no cuentan', () => {
    expect(m.get('25701').some(x => x.ot_id === 'ot3')).toBe(false);
  });
  it('solo coincide el ID de origen: posible, nunca confirmado', () => {
    const l = m.get('25702');
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ ot_id: 'ot2', certeza: 'posible' });
    expect(l[0].nota).toMatch(/ID de origen/);
  });
  it('número repetido en Prensas o en Lotes: posible', () => {
    const dup = movimientosPorLotePrensa([...prensa, { lote: 25701 }], lotes);
    expect(dup.get('25701').every(x => x.certeza === 'posible')).toBe(true);
    const dupL = movimientosPorLotePrensa(prensa, { ...lotes, lotes: [{ lote: '25701' }, { lote: '25701' }] });
    expect(dupL.get('25701').every(x => x.certeza === 'posible')).toBe(true);
  });
  it('sin cruce no inventa nada', () => {
    expect(movimientosPorLotePrensa([{ lote: 99999 }], lotes).size).toBe(0);
    expect(movimientosPorLotePrensa(prensa, {}).size).toBe(0);
    expect(movimientosPorLotePrensa(prensa, null).size).toBe(0);
  });
  it('enlace a la OT en Lotes', () => {
    expect(urlOT('ot 1')).toBe('/lotes/?orden=ot%201');
  });
});
