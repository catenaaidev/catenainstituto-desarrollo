import { describe, it, expect } from 'vitest';
import { estadoAnalisis, estadoLote } from '../public/prensas/js/formato-condicional.js';
import { reglasAlertas } from '../public/shared/reglas-alertas.js';

const r = reglasAlertas(null);
const R = { PH_MAX: r.ph_max, AV_MAX: r.av_max, AV_ATENCION: r.av_atencion, GLUC_MAX: r.gluc_max, MALICO_MAX: r.malico_max,
  VENCIDO_DIAS: r.vencido_dias, PROXIMO_DIAS: r.proximo_dias, AV_INVALIDA: -999 };

describe('formato condicional (usa las reglas existentes)', () => {
  it('pH', () => {
    expect(estadoAnalisis('ph', 4.5, R).estado).toBe('rojo');
    expect(estadoAnalisis('ph', 3.6, R).estado).toBe('ok');
  });
  it('AV: rojo, ámbar, verde y -999', () => {
    expect(estadoAnalisis('av', 1.2, R).estado).toBe('rojo');
    expect(estadoAnalisis('av', R.AV_MAX, R).estado).toBe('rojo');
    expect(estadoAnalisis('av', (R.AV_ATENCION + R.AV_MAX) / 2, R).estado).toBe('ambar');
    expect(estadoAnalisis('av', 0.4, R).estado).toBe('ok');
    expect(estadoAnalisis('av', -999, R).estado).toBe('rojo');
  });
  it('gluc y málico', () => {
    expect(estadoAnalisis('gluc', 5, R).estado).toBe('rojo');
    expect(estadoAnalisis('gluc', 1, R).estado).toBe('ok');
    expect(estadoAnalisis('malico', 0.9, R).estado).toBe('rojo');
    expect(estadoAnalisis('malico', 0.1, R).estado).toBe('ok');
  });
  it('sin dato o columna sin regla: sin color', () => {
    expect(estadoAnalisis('ph', null, R)).toBeNull();
    expect(estadoAnalisis('ph', '', R)).toBeNull();
    expect(estadoAnalisis('etanol', 14, R)).toBeNull();
  });
  it('cada estado trae texto (no depende del color)', () => {
    for (const [k, v] of [['ph', 5], ['av', 0.9], ['gluc', 1], ['malico', 2]]) expect(estadoAnalisis(k, v, R).texto.length).toBeGreaterThan(5);
  });
  it('lote: NO OK rojo, vencido/atención/próximo ámbar, resto verde, sin análisis nada', () => {
    const base = { sinAnalisis: false, noOk: false, vencido: false, proximo: false, av: 0.3, dias: 10, criterios: '' };
    expect(estadoLote({ ...base, noOk: true, criterios: 'pH' }, R).estado).toBe('rojo');
    expect(estadoLote({ ...base, vencido: true, dias: 99 }, R).estado).toBe('ambar');
    expect(estadoLote({ ...base, proximo: true }, R).estado).toBe('ambar');
    expect(estadoLote({ ...base, av: (R.AV_ATENCION + R.AV_MAX) / 2 }, R).estado).toBe('ambar');
    expect(estadoLote(base, R).estado).toBe('ok');
    expect(estadoLote({ ...base, sinAnalisis: true }, R)).toBeNull();
    expect(estadoLote(undefined, R)).toBeNull();
  });
});
