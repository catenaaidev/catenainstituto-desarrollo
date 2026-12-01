import { describe, it, expect } from 'vitest';
import { coincideLote, etiquetaLote, buscarLotes, loteValido, loteUnico, filtrarConResaltados,
  operarioInicial, litrosPrevistos, litrosInicialesTanque, destinoTanqueValido } from '../public/lotes/js/ux-clics.js';
import { htmlCabeceraOrden } from '../public/lotes/js/orden-guardada-cabecera.js';

const lotes = [
  { lote: 26217, id_texto: 'MB GUA 26', variedad: 'Malbec', vasija_actual: 'T 201' },
  { lote: 26218, id_texto: 'CS UCO 26', variedad: 'Cabernet Sauvignon', vasija_actual: 'B12' },
  { lote: 25100, id_texto: 'Pinot Réserve', variedad: 'Pinot Noir', vasija_actual: '' },
];

describe('búsqueda de lotes', () => {
  it('por número, id, variedad (sin acentos) y vasija', () => {
    expect(buscarLotes(lotes, '26217').map(l => l.lote)).toEqual([26217]);
    expect(buscarLotes(lotes, 'uco').map(l => l.lote)).toEqual([26218]);
    expect(buscarLotes(lotes, 'malbec').map(l => l.lote)).toEqual([26217]);
    expect(buscarLotes(lotes, 'reserve').map(l => l.lote)).toEqual([25100]);
    expect(buscarLotes(lotes, 't 201').map(l => l.lote)).toEqual([26217]);
  });
  it('el prefijo numérico va antes y todas las palabras deben coincidir', () => {
    expect(buscarLotes(lotes, '262').map(l => l.lote)).toEqual([26217, 26218]);
    expect(buscarLotes(lotes, 'cabernet b12')).toHaveLength(1);
    expect(buscarLotes(lotes, 'cabernet t 201')).toHaveLength(0);
    expect(buscarLotes(lotes, '')).toEqual([]);
  });
  it('coincideLote sin texto deja pasar todo', () => {
    expect(coincideLote(lotes[0], '')).toBe(true);
    expect(coincideLote(lotes[0], 'cabernet')).toBe(false);
  });
  it('solo lotes válidos: loteValido exacto, loteUnico por única coincidencia', () => {
    expect(loteValido(lotes, '26217')).toBe(lotes[0]);
    expect(loteValido(lotes, '2621')).toBeNull();
    expect(loteUnico(lotes, 'malbec')).toBe(lotes[0]);
    expect(loteUnico(lotes, '262')).toBeNull();
    expect(loteUnico(lotes, 'zzz')).toBeNull();
  });
  it('etiqueta muestra variedad, id y vasija actual', () => {
    expect(etiquetaLote(lotes[0])).toBe('26217 · Malbec · MB GUA 26 · en T 201');
    expect(etiquetaLote({ lote: 7 })).toBe('7');
  });
});

describe('lote nuevo en su lugar', () => {
  it('el resaltado aparece aunque el filtro lo esconda, sin moverlo de orden', () => {
    const filas = [{ n: 1, l: 100 }, { n: 2, l: 0 }, { n: 3, l: 50 }];
    const nuevo = filas[1];
    const r = filtrarConResaltados(filas, f => f === nuevo, f => f.l > 0);
    expect(r.map(f => f.n)).toEqual([1, 2, 3]);
    expect(filtrarConResaltados(filas, () => false, f => f.l > 0).map(f => f.n)).toEqual([1, 3]);
  });
});

describe('precargas de la confirmación', () => {
  it('operario: el usuario de la sesión, vacío si no hay', () => {
    expect(operarioInicial(' ana ')).toBe('ana');
    expect(operarioInicial('—')).toBe('');
    expect(operarioInicial(undefined)).toBe('');
  });
  it('litros: reales primero, si no los previstos', () => {
    expect(litrosPrevistos(120, 300)).toBe(120);
    expect(litrosPrevistos('', 300)).toBe(300);
    expect(litrosPrevistos(null, null)).toBeNull();
  });
  it('tanque con tabla no se precarga (valen los cm); sin tabla sí', () => {
    const padron = [{ num: '201', tabla: 'tanque-75hl', activa: true }, { num: '97', tabla: null, activa: true }];
    expect(litrosInicialesTanque(padron, 'T 201', '', 500)).toBe('');
    expect(litrosInicialesTanque(padron, 'T 97', '', 500)).toBe(500);
    expect(litrosInicialesTanque(padron, '', undefined, 500)).toBe(500);
    expect(litrosInicialesTanque(padron, 'T 201', 480, 500)).toBe(480);
  });
  it('tanque destino: del padrón o vacío', () => {
    const padron = [{ num: '201', activa: true }, { num: '202', activa: false }];
    expect(destinoTanqueValido(padron, 'T 201')).toBe(true);
    expect(destinoTanqueValido(padron, '')).toBe(true);
    expect(destinoTanqueValido(padron, 'T 202')).toBe(false);
    expect(destinoTanqueValido(padron, 'T 999')).toBe(false);
  });
});

describe('OT guardada: el botón destructivo dice Anular, va aparte', () => {
  const o = { id: 'oh-1', tipo: 'agregados', ot: 'B241', fecha: '2026-11-04', estado: 'pendiente', anulada: null };
  it('Anular orden al final, separado y sin la palabra Eliminar', () => {
    const h = htmlCabeceraOrden(o, { puedeEditar: true });
    expect(h).toContain('Anular orden');
    expect(h).not.toContain('Eliminar');
    expect(h.indexOf('oh-sep')).toBeGreaterThan(h.indexOf('data-oha="reimprimir"'));
    expect(h.indexOf('data-oha="anular"')).toBeGreaterThan(h.indexOf('oh-sep'));
    expect(h).toContain('class="btn danger"');
  });
  it('sin permiso no hay Anular', () => {
    expect(htmlCabeceraOrden(o, { puedeEditar: false })).not.toContain('Anular orden');
  });
});
