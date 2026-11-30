import { describe, it, expect } from 'vitest';
import { generarDpl, limpiar, sustituir, STX, CR } from '../src/etiquetas/dpl';
import { normalizarPlantilla, camposUsados } from '../src/etiquetas/plantilla';

const plantilla = (elementos: unknown[]) => {
  const n = normalizarPlantilla({ ancho: 100, alto: 50, elementos });
  if (!n.ok) throw new Error(n.errores.join());
  return n.plantilla;
};

describe('DPL: estructura', () => {
  const p = plantilla([
    { tipo: 'texto', x: 5, y: 3.5, texto: 'Lote {{lote}}', fuente: 2, escala: 3 },
    { tipo: 'code128', x: 5, y: 15, alto: 12, modulo: 2, texto: '{{lote}}' },
    { tipo: 'qr', x: 70, y: 5, modulo: 4, ecc: 'Q', texto: '{{barrica}}' },
    { tipo: 'linea', x: 0, y: 30, ancho: 100, alto: 0.4 },
    { tipo: 'caja', x: 1, y: 1, ancho: 98, alto: 48, grosor: 0.5 },
  ]);
  const { dpl, faltantes } = generarDpl(p, { lote: 'L-1', barrica: 'B9' }, { copias: 3 });
  const l = dpl.split(CR);
  it('abre y cierra el formato en orden', () => {
    expect(l[0]).toBe(`${STX}m`);
    expect(l[1]).toBe(`${STX}L`);
    expect(l[2]).toBe('D11');
    expect(l[3]).toBe('H10');
    expect(l[4]).toBe('PE');
    expect(l.at(-3)).toBe('Q0003');
    expect(l.at(-2)).toBe('E');
    expect(l.at(-1)).toBe('');
    expect(faltantes).toEqual([]);
  });
  it('registros en décimas de mm, fila antes que columna', () => {
    expect(l).toContain('1233000' + '0035' + '0050' + 'Lote L-1');
    expect(l).toContain('1E22' + '120' + '0150' + '0050' + 'L-1');
    expect(l).toContain('1W1c44000' + '0050' + '0700' + 'QA,B9');
  });
  it('código legible debajo y línea/caja', () => {
    expect(l).toContain('1211000' + '0280' + '0050' + 'L-1');
    expect(l).toContain('1X11000' + '0300' + '0000' + 'L' + '1000' + '0004');
    expect(l).toContain('1X11000' + '0010' + '0010' + 'B' + '0980' + '0480' + '0005' + '0005');
  });
});

describe('DPL: rotación, fuentes y límites', () => {
  it('rotación 90 -> 2 y fuente escalable', () => {
    const { dpl } = generarDpl(plantilla([{ tipo: 'texto', x: 1, y: 2, texto: 'A', rot: 90, fuente: 9, pt: 12 }]));
    expect(dpl.split(CR)).toContain('2911A12' + '0020' + '0010' + 'A');
  });
  it('acota copias y no genera elementos vacíos', () => {
    const r = generarDpl(plantilla([{ tipo: 'qr', x: 0, y: 0, texto: '' }, { tipo: 'texto', x: 0, y: 0, texto: '' }]), {}, { copias: 99999 });
    expect(r.dpl).toContain('Q9999');
    expect(r.dpl.split(CR).filter((x) => /^[1-4]/.test(x))).toEqual([]);
    expect(r.advertencias.join()).toMatch(/QR vacío/);
  });
});

describe('DPL: campos variables', () => {
  it('reemplaza sin importar mayúsculas/espacios e informa faltantes', () => {
    const f = new Set<string>();
    expect(sustituir('{{ Lote }}-{{vasija}}-{{x}}', { lote: 'L1', vasija: 'T2' }, f)).toBe('L1-T2-');
    expect([...f]).toEqual(['x']);
  });
  it('camposUsados', () => {
    expect(camposUsados(plantilla([{ tipo: 'texto', x: 0, y: 0, texto: '{{lote}} {{ Fecha }}' }])).sort()).toEqual(['fecha', 'lote']);
  });
  it('generarDpl devuelve los campos sin dato', () => {
    const r = generarDpl(plantilla([{ tipo: 'texto', x: 0, y: 0, texto: '{{variedad}}' }]), {});
    expect(r.faltantes).toEqual(['variedad']);
  });
});

describe('DPL: escape de caracteres', () => {
  it('quita acentos y pasa a ASCII', () => {
    expect(limpiar('Cabernet Sauvignon ñandú Tórrontés 5º')).toBe('Cabernet Sauvignon nandu Torrontes 5o');
  });
  it('no deja pasar STX, CR, LF ni "^" (no pueden inyectar comandos)', () => {
    const av: string[] = [];
    const s = limpiar('A\x02B\rC\nD^01E', av);
    expect(s).not.toMatch(/[\x00-\x1f^]/);
    expect(av.length).toBe(1);
    const r = generarDpl(plantilla([{ tipo: 'texto', x: 0, y: 0, texto: 'x\r\x02Ey' }]));
    expect(r.dpl.split(STX).length).toBe(3); // solo "m" y "L"
    expect(r.dpl.split(CR).filter((x) => x === 'E').length).toBe(1);
  });
  it('un dato con {{campo}} dentro del valor no se re-expande', () => {
    const r = generarDpl(plantilla([{ tipo: 'texto', x: 0, y: 0, texto: '{{lote}}' }]), { lote: '{{vasija}}' });
    expect(r.dpl).toContain('{{vasija}}');
    expect(r.faltantes).toEqual([]);
  });
});

describe('Plantilla: validación', () => {
  it('rechaza tipos desconocidos y acota tamaños', () => {
    expect(normalizarPlantilla({ elementos: [{ tipo: 'foto' }] }).ok).toBe(false);
    const n = normalizarPlantilla({ ancho: 99999, alto: -5, elementos: [] });
    expect(n.ok && n.plantilla.ancho).toBe(300);
    expect(n.ok && n.plantilla.alto).toBe(10);
  });
});
