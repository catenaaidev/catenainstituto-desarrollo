import { describe, it, expect } from 'vitest';
import { techoSo2Prensas, problemaTechoConfig, proponerCorreccionesSo2, filasHojaSo2, problemasHojaSo2 }
  from '../public/prensas/js/so2-prensas.js';
import { calcCorreccionSO2 } from '../public/lotes/js/so2-calculo.js';
import { objetivoSo2Libre } from '../public/lotes/js/dash-metricas.js';
import { CRITERIOS_DEFAULT } from '../public/lotes/js/criterios.js';
import { htmlHojaAccion } from '../public/prensas/js/hojas-prensas.js';

const datos = (analisis, config) => ({ lotes: [{ lote: 25701, variedad: 'Malbec', litros: 5000 }], analisis, config });
const ana = (o = {}) => ({ lote: 25701, mes: 3, fecha: '2026-03-10', ph: 3.5, so2l: 20, ...o });

describe('techo de SO2 de Prensas', () => {
  it('por defecto 40; solo se puede bajar', () => {
    expect(techoSo2Prensas(null)).toBe(40);
    expect(techoSo2Prensas({ so2_prensas: { techo: 35 } })).toBe(35);
    expect(techoSo2Prensas({ so2_prensas: { techo: 60 } })).toBe(40);
    expect(techoSo2Prensas({ so2_prensas: { techo: 0 } })).toBe(40);
    expect(techoSo2Prensas({ so2_prensas: { techo: 'x' } })).toBe(40);
  });
  it('validación del campo de Configuración', () => {
    expect(problemaTechoConfig('')).toBeNull();
    expect(problemaTechoConfig('38,5')).toBeNull();
    expect(problemaTechoConfig('41')).toMatch(/40/);
    expect(problemaTechoConfig('-3')).not.toBeNull();
    expect(problemaTechoConfig('abc')).not.toBeNull();
  });
});

describe('propuesta de corrección por lote', () => {
  it('usa la fórmula y el objetivo de Lotes, limitado al techo', () => {
    const [p] = proponerCorreccionesSo2(datos([ana({ ph: 3.9, so2l: 20 })]), datos([]).lotes);
    const molecular = objetivoSo2Libre(3.9, CRITERIOS_DEFAULT);
    expect(molecular).toBeGreaterThan(40);       // a pH 3,9 el molecular pide más que el techo
    expect(p.objetivo).toBe(40);
    expect(p.estado).toBe('corregir');
    const r = calcCorreccionSO2(20, 40, 5000, 3.9);
    expect(p.ml).toBeCloseTo(Math.floor(r.ml_exactos * 10) / 10, 5);
    expect(p.ml).toBeLessThanOrEqual(r.ml_exactos);
  });
  it('con pH bajo el objetivo es el molecular (o el piso), sin pasar el techo', () => {
    const [p] = proponerCorreccionesSo2(datos([ana({ ph: 3.3, so2l: 10 })]), datos([]).lotes);
    expect(p.objetivo).toBeLessThanOrEqual(40);
    expect(p.objetivo).toBeCloseTo(objetivoSo2Libre(3.3, CRITERIOS_DEFAULT), 5);
  });
  it('techo configurado más bajo manda', () => {
    const [p] = proponerCorreccionesSo2(datos([ana({ ph: 3.9, so2l: 20 })], { so2_prensas: { techo: 30 } }), datos([]).lotes);
    expect(p.objetivo).toBe(30);
    expect(p.techo).toBe(30);
  });
  it('techo configurado en 60 no se respeta: tope 40', () => {
    const [p] = proponerCorreccionesSo2(datos([ana({ ph: 3.9, so2l: 20 })], { so2_prensas: { techo: 60 } }), datos([]).lotes);
    expect(p.objetivo).toBeLessThanOrEqual(40);
  });
  it('toma el ULTIMO so2l y pH válidos (no -999) por fecha', () => {
    const rows = [ana({ fecha: '2026-01-10', so2l: 5, ph: 3.2 }), ana({ fecha: '2026-03-10', so2l: 22, ph: 3.5 }),
      ana({ fecha: '2026-04-10', so2l: -999, ph: null })];
    const [p] = proponerCorreccionesSo2(datos(rows), datos([]).lotes);
    expect(p.so2l).toBe(22);
    expect(p.ph).toBe(3.5);
  });
  it('no propone nada sin so2l, sin pH, sin litros o vaciado; ni si ya alcanza el objetivo', () => {
    const lote = (extra) => [{ lote: 25701, litros: 5000, ...extra }];
    expect(proponerCorreccionesSo2(datos([ana({ so2l: null })]), lote())[0].estado).toBe('sin_so2');
    expect(proponerCorreccionesSo2(datos([ana({ ph: null })]), lote())[0].estado).toBe('sin_ph');
    expect(proponerCorreccionesSo2(datos([ana()]), lote({ litros: null }))[0].estado).toBe('sin_litros');
    expect(proponerCorreccionesSo2(datos([ana()]), lote({ litros: 0 }))[0].estado).toBe('vaciado');
    const alto = proponerCorreccionesSo2(datos([ana({ so2l: 45 })]), lote())[0];
    expect(alto.estado).toBe('ok');
    expect(alto.ml).toBeNull();
  });
  it('lote sin análisis', () => {
    expect(proponerCorreccionesSo2(datos([]), datos([]).lotes)[0].estado).toBe('sin_so2');
  });
});

describe('hoja por lote', () => {
  const props = () => proponerCorreccionesSo2(datos([ana({ ph: 3.9, so2l: 20 })]), datos([]).lotes);
  it('arma filas con la dosis y los metadatos', () => {
    const f = filasHojaSo2(props(), 2026);
    expect(f).toHaveLength(1);
    expect(f[0].ml).toBe(String(props()[0].ml));
    expect(f[0].so2).toMatchObject({ actual: 20, objetivo: 40, litros: 5000, techo: 40 });
    expect(problemasHojaSo2(f)).toEqual([]);
  });
  it('bloquea a mano una dosis por encima del techo', () => {
    const f = filasHojaSo2(props(), 2026);
    f[0].ml = String(Number(f[0].ml) * 2);
    expect(problemasHojaSo2(f).join(' ')).toMatch(/techo/);
  });
  it('bloquea un objetivo manipulado por encima del techo', () => {
    const f = filasHojaSo2(props(), 2026);
    f[0].so2.objetivo = 45;
    expect(problemasHojaSo2(f).join(' ')).toMatch(/techo/);
  });
  it('filas sin metadatos (manuales) no se validan', () => {
    expect(problemasHojaSo2([{ lote: 1, ml: '999' }])).toEqual([]);
  });
  it('el papel dice mL por lote y no "por vasija"; el modo común no cambia', () => {
    const f = filasHojaSo2(props(), 2026);
    const por = htmlHojaAccion({ filas: f, fecha: '2026-11-30', modo: 'por-lote', techo: 40, ml: '250' });
    expect(por).toContain('mL a agregar (lote)');
    expect(por).toContain('techo de 40 ppm');
    expect(por).not.toContain('Por cada barril/vasija');
    const normal = htmlHojaAccion({ filas: f, fecha: '2026-11-30', ml: '250' });
    expect(normal).toContain('mL por vasija');
    expect(normal).toContain('Por cada barril/vasija agregar <b>250 mL');
  });
});
