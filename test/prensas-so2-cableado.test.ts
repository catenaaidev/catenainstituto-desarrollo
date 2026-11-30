import { env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';

describe('Prensas: cableado de SO2, movimientos, formato condicional y cinta roja', () => {
  const app = env.PRENSAS_JS['app.js'];
  const html = env.PRENSAS_HTML;
  it('el puente expone los módulos nuevos', () => {
    const p = env.PRENSAS_JS['js/puente.js'];
    for (const f of ['so2-prensas.js', 'movimientos-lotes.js', 'formato-condicional.js']) expect(p).toContain(f);
  });
  it('so2-prensas reutiliza los módulos de Lotes por import, sin copiar la fórmula', () => {
    const s = env.PRENSAS_JS['js/so2-prensas.js'];
    for (const f of ['lotes/js/so2-calculo.js', 'lotes/js/dash-metricas.js', 'lotes/js/criterios.js']) expect(s).toContain(f);
    expect(s).not.toContain('* 1.5');
  });
  it('vista Correcciones SO2 y techo en Configuración', () => {
    expect(html).toContain('id="v-so2"');
    expect(html).toContain('data-v="so2"');
    expect(html).toContain('id="cfgSo2"');
    expect(app).toContain('so2_prensas');
    expect(app).toContain('problemasHojaSo2');
  });
  it('movimientos desde Lotes: solo con rol en Lotes y solo lectura', () => {
    expect(app).toContain("fetch('/lotes/api/datos')");
    expect(app).toContain('window.CIW.modulos.lotes');
    expect(html).toContain('id="movLotesWrap"');
  });
  it('formato condicional con leyenda', () => {
    expect(html).toContain('sw fc-rojo');
    expect(html).toContain('sw fc-ambar');
    expect(html).toContain('sw fc-ok');
    expect(app).toContain('fc:o=>PM().estadoAnalisis(');
  });
  it('cinta roja: llama al endpoint de Barriles con el motivo Degustación y tiene entrada manual', () => {
    expect(app).toContain('/barriles/api/cinta-roja');
    expect(app).toContain("motivo:'Degustación'");
    expect(app).toContain('BarcodeDetector');
    expect(app).toContain('/barriles/zxing.min.js');
    expect(html).toContain('id="btnCintaRoja"');
  });
});
