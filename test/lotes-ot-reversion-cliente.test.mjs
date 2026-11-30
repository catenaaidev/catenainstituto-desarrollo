/* "Volver a no ejecutada" (escondite de admin): efectos en OT, movimientos y lotes. */
import { describe, it, expect } from 'vitest';
import { proponer, aplicarPropuesta } from '../public/lotes/js/propuesta-ot.js';
import { puedeRevertir, revertirOT, planReversion, motivoValido } from '../public/lotes/js/ot-reversion.js';

const PADRON = [{ num: '189', tipo: 'TANQUE AC.INOX.', cap_real: 4200, tabla: 'tanque-40hl', activa: true }];
const DOCE = Array.from({ length: 12 }, (_, i) => ({ num: '1' + i, cap: 225, estado: 'LLENO' }));

function caso() {
  const datos = {
    lotes: [{ lote: 26218, cap225: 12, cap50: null, cap200: null, cap500: null, vasija_grande: null, litros_actuales: 2675, vasija_actual: 'Nave 3' }],
    mermas: [], movimientos: [{ id: 'ot-1-0', estado: 'ejecutado', lote: '26218' }],
  };
  const ot = { id: 'ot-1', ot: '0970', plantilla: 'barricas-barricas', fecha: '2026-10-01', destino: 'T 189', lote_corte: null, estado: 'ejecutado',
    lotes: [{ lote: '26218', barriles: DOCE, litros_previstos: 2700, barricas_previstas: null, mov_id: 'ot-1-0', aplicado: null }] };
  const p = proponer({ ot, lotes: datos.lotes, mermas: datos.mermas, padron: PADRON, hoy: '2026-10-01',
    entradas: { por_lote: [{ barricas_llenas: 11, mermas: [{ barril: '777', cap: 225, litros: 180 }] }], corte: null } });
  aplicarPropuesta(datos, ot, p, new Set(['26218']), 'ana', '2026-10-01');
  return { datos, ot };
}

describe('ot-reversion', () => {
  it('solo admin y solo ejecutadas', () => {
    const { ot } = caso();
    expect(puedeRevertir(ot, 'admin')).toBe(true);
    expect(puedeRevertir(ot, 'editor')).toBe(false);
    expect(puedeRevertir({ ...ot, estado: 'pendiente' }, 'admin')).toBe(false);
  });
  it('exige motivo', () => {
    expect(motivoValido('  ')).toBe(false);
    expect(motivoValido('error de carga')).toBe(true);
    const { datos, ot } = caso();
    expect(revertirOT(datos, ot, { motivo: 'x', autor: 'a', fecha: '2026-11-05' }).ok).toBe(false);
    expect(ot.estado).toBe('ejecutado');
  });
  it('deja la OT y sus movimientos pendientes, marca reversion y devuelve los lotes', () => {
    const { datos, ot } = caso();
    expect(datos.lotes[0].litros_actuales).not.toBe(2675);
    const r = revertirOT(datos, ot, { motivo: 'Se confirmó mal', autor: 'Ana', fecha: '2026-11-05' });
    expect(r).toMatchObject({ ok: true, volvieron: 1, sinDeshacer: [] });
    expect(ot.estado).toBe('pendiente');
    expect(datos.movimientos[0].estado).toBe('pendiente');
    expect(ot.reversion).toEqual({ motivo: 'Se confirmó mal', autor: 'Ana', fecha: '2026-11-05' });
    expect(datos.lotes[0].litros_actuales).toBe(2675);
    expect(datos.lotes[0].vasija_actual).toBe('Nave 3');
    expect(ot.lotes[0].aplicado).toBe(null);
  });
  it('un lote que cambió después no se toca y se avisa', () => {
    const { datos, ot } = caso();
    datos.lotes[0].litros_actuales = 1;
    expect(planReversion(datos, ot).sinDeshacer).toEqual([{ lote: '26218', accion: 'cambiado' }]);
    const r = revertirOT(datos, ot, { motivo: 'Se confirmó mal', autor: 'Ana', fecha: '2026-11-05' });
    expect(r.ok).toBe(true);
    expect(datos.lotes[0].litros_actuales).toBe(1);
    expect(ot.lotes[0].aplicado).not.toBe(null);
    expect(ot.estado).toBe('pendiente');
  });
});
