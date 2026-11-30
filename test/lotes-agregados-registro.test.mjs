import { describe, it, expect } from 'vitest';
import { filasRegistroAgregados, filtrarRegistro, csvRegistro, celdaCsv, origenDe } from '../public/lotes/js/agregados-registro.js';

const datos = {
  analisis: [
    { lote: '26100', fecha_analisis: '2026-11-03', agregados: [
      { producto: 'Quitosano', cantidad: 50, unidad: 'g', ot_n: 'B240', registrado_por: 'ana' },
      { producto: 'TH2', cantidad: 10, unidad: 'g', ot_n: '0970', registrado_por: 'bob' },
      { producto: 'DAP', cantidad: 5, unidad: 'g', ot_n: null, anulada: { por: 'x', en: 'y' } }] },
    { lote: '26101', fecha_analisis: '2026-11-05', correccion: { mbk_a_agregar: 12.5, ml_exactos: 100, ot_n: 'B300', fecha: '2026-11-05', vasija: '201' } },
    { lote: '26101', fecha_analisis: '2026-11-06', ph: 3.5 },
  ],
  ordenes_hojas: [{ tipo: 'agregados', ot: 'B240' }],
  ordenes_correccion: [{ numero: 'B300' }],
  ordenes_trabajo: [{ ot: '0970', destino: 'T 214', lotes: [{ lote: '26100', destino_real: 'T 212' }] }],
};

describe('registro central de agregados', () => {
  it('lee agregados y correcciones SO2 con su origen, sin copiar nada', () => {
    const f = filasRegistroAgregados(datos);
    expect(f.length).toBe(4);
    const por = p => f.find(x => x.producto === p);
    expect(por('Quitosano')).toMatchObject({ origen: 'hoja', quien: 'ana', cantidad_texto: '50 g' });
    expect(por('TH2')).toMatchObject({ origen: 'ot', vasija: 'T 212' });
    expect(por('DAP')).toMatchObject({ origen: 'manual', anulado: true });
    expect(f.find(x => x.tipo === 'so2')).toMatchObject({ origen: 'orden_corr', vasija: 'T 201', lote: '26101' });
    expect(f[0].fecha >= f[1].fecha).toBe(true);
  });
  it('origenDe', () => {
    expect(origenDe(datos, '', false)).toBe('manual');
    expect(origenDe(datos, 'Z9', true)).toBe('orden_corr');
  });
  it('filtra por lote, vasija, producto, fecha y origen; esconde anulados salvo pedido', () => {
    const f = filasRegistroAgregados(datos);
    expect(filtrarRegistro(f, {}).length).toBe(3);
    expect(filtrarRegistro(f, { verAnulados: true }).length).toBe(4);
    expect(filtrarRegistro(f, { lote: '26101' }).length).toBe(1);
    expect(filtrarRegistro(f, { vasija: 't 212' }).map(x => x.producto)).toEqual(['TH2']);
    expect(filtrarRegistro(f, { producto: 'quito' }).length).toBe(1);
    expect(filtrarRegistro(f, { origen: 'hoja' }).length).toBe(1);
    expect(filtrarRegistro(f, { desde: '2026-11-04' }).length).toBe(1);
    expect(filtrarRegistro(f, { hasta: '2026-11-03' }).length).toBe(2);
  });
  it('CSV: BOM, separador ;, comillas y sin formulas', () => {
    expect(celdaCsv('=1+1')).toBe("'=1+1");
    expect(celdaCsv('a;b')).toBe('"a;b"');
    expect(celdaCsv('di"jo')).toBe('"di""jo"');
    const csv = csvRegistro(filasRegistroAgregados(datos));
    expect(csv.startsWith('﻿Lote;Fecha;Producto')).toBe(true);
    expect(csv.split('\r\n').length).toBe(5);
    expect(csv).toContain('Quitosano;50;g;B240;Hoja de agregados');
  });
});
