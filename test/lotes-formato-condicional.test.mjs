import { describe, it, expect } from 'vitest';
import { nivelFilaLote, nivelCeldaAnalisis, techoDeLote } from '../public/lotes/js/formato-condicional.js';

const ver = (fuera = [], dentro = []) => ({ fuera: new Set(fuera), dentro: new Set(dentro) });

describe('formato condicional: filas de Lotes', () => {
  it('sin datos del servidor no pinta', () => expect(nivelFilaLote(null)).toBeNull());
  it('alarmas = fuera (clase crit) con el motivo en el texto', () => {
    const r = nivelFilaLote({ alarmas: ['frecuencia_vencida', 'so2_no_ok'], vencido: true });
    expect(r).toMatchObject({ nivel: 'fuera', clase: 'crit' });
    expect(r.texto).toContain('frecuencia de análisis vencida');
    expect(r.texto).toContain('SO₂ fuera de criterio');
  });
  it('vencido sin alarmas = atención (clase venc)', () => {
    expect(nivelFilaLote({ alarmas: [], vencido: true })).toMatchObject({ nivel: 'atencion', clase: 'venc' });
  });
  it('sin alarmas ni vencido = dentro (clase ok)', () => {
    expect(nivelFilaLote({ alarmas: [], vencido: false })).toMatchObject({ nivel: 'dentro', clase: 'ok' });
  });
});

describe('formato condicional: celdas de Análisis', () => {
  it('lo que dice el veredicto manda; sin veredicto no se pinta', () => {
    expect(nivelCeldaAnalisis({ metric: 'ph', valor: 4, ver: ver(['ph']) })).toMatchObject({ nivel: 'fuera', texto: 'Fuera de criterio' });
    expect(nivelCeldaAnalisis({ metric: 'ph', valor: 3.5, ver: ver([], ['ph']) })).toMatchObject({ nivel: 'dentro' });
    expect(nivelCeldaAnalisis({ metric: 'ph', valor: 3.5, ver: ver() })).toBeNull();
  });
  it('SO2 libre sobre el techo = atención, salvo que ya sea fuera', () => {
    expect(nivelCeldaAnalisis({ metric: 'so2_libre', valor: '45', ver: ver([], ['so2_libre']), techo: 40 }))
      .toMatchObject({ nivel: 'atencion' });
    expect(nivelCeldaAnalisis({ metric: 'so2_libre', valor: 45, ver: ver(['so2_libre']), techo: 40 })).toMatchObject({ nivel: 'fuera' });
    expect(nivelCeldaAnalisis({ metric: 'so2_libre', valor: 35, ver: ver([], ['so2_libre']), techo: 40 })).toMatchObject({ nivel: 'dentro' });
    expect(nivelCeldaAnalisis({ metric: 'ph', valor: 99, ver: ver(), techo: 40 })).toBeNull();
  });
  it('el techo sale de la configuración existente', () => {
    expect(techoDeLote({}, { variedad: 'Malbec' })).toBe(40);
    expect(techoDeLote({ criterios_fml: { default: { so2_libre_techo: 35 } } }, { variedad: 'Malbec' })).toBe(35);
  });
});
