/* Prensas "en clics": repetidos al cargar, análisis suelto y degustación sin desmarque accidental. */
import { describe, it, expect } from 'vitest';
import { huellaAnalisis, marcarRepetidos, itemsACargar, textoBotonCarga, textoRepetidos, nuevoAnalisis, validarAnalisisSuelto }
  from '../public/prensas/js/carga-prensas.js';
import { fijarEstado, quitarEstado, restaurar, planOkMasivo, marcarOkMasivo, deshacerMasivo, resumenLotes }
  from '../public/prensas/js/degustacion.js';

const fila = (o = {}) => ({ lote: 101, fecha: '2026-03-10', etanol: 13.5, ph: 3.6, av: 0.5, gluc: 1, malico: 0.1, lactico: null, at: 5, azucar: 1, so2l: 25, ...o });
const item = (row, estado = 'ok') => ({ row, estado, motivo: 'Se carga' });

describe('repetidos al pegar', () => {
  it('marca lo ya cargado aunque lo guardado tenga más campos y distinto formato numérico', () => {
    const guardado = { ...fila({ ph: '3,6', lote: '101' }), so2t: 80, ot: '26004', mes: 3 };
    const items = [item(fila())];
    expect(marcarRepetidos(items, [guardado])).toBe(1);
    expect(items[0].estado).toBe('dup');
    expect(items[0].motivo).toBe('Ya cargado');
  });
  it('un solo valor distinto entra', () => {
    const items = [item(fila({ ph: 3.61 }))];
    expect(marcarRepetidos(items, [fila()])).toBe(0);
    expect(items[0].estado).toBe('ok');
  });
  it('repetido dentro del mismo pegado: entra el primero', () => {
    const items = [item(fila()), item(fila())];
    expect(marcarRepetidos(items, [])).toBe(1);
    expect(items.map(i => i.estado)).toEqual(['ok', 'dup']);
    expect(itemsACargar(items)).toHaveLength(1);
  });
  it('las filas con error no cuentan como anterior ni se marcan', () => {
    const items = [item(fila(), 'err'), item(fila())];
    expect(marcarRepetidos(items, [])).toBe(0);
    expect(items[1].estado).toBe('ok');
  });
  it('volver a analizar es idempotente', () => {
    const items = [item(fila())];
    marcarRepetidos(items, [fila()]);
    marcarRepetidos(items, []);
    expect(items[0].estado).toBe('ok');
  });
  it('otra fecha u otro lote es otro análisis', () => {
    expect(huellaAnalisis(fila())).not.toBe(huellaAnalisis(fila({ fecha: '2026-03-11' })));
    expect(huellaAnalisis(fila())).not.toBe(huellaAnalisis(fila({ lote: 102 })));
  });
  it('textos', () => {
    expect(textoBotonCarga(12)).toBe('Cargar 12 análisis');
    expect(textoRepetidos(3)).toBe('3 repetidos no se cargan');
    expect(textoRepetidos(1)).toBe('1 repetido no se carga');
    expect(textoRepetidos(0)).toBe('');
  });
  it('nuevoAnalisis tiene la forma guardada', () => {
    const a = nuevoAnalisis(fila(), 3);
    expect(a).toMatchObject({ lote: 101, mes: 3, fecha: '2026-03-10', ph: 3.6, so2l: 25, ot: null, so2t: null });
  });
});

describe('análisis suelto', () => {
  const reglas = { PH_MAX: 4, AV_MAX: 1, GLUC_MAX: 3, MALICO_MAX: 0.5, AV_INVALIDA: -999 };
  const ctx = (extra = {}) => ({ lotesValidos: new Set([101, 102]), reglas, existentes: [], ...extra });
  it('guarda un análisis válido con coma decimal', () => {
    const r = validarAnalisisSuelto({ lote: '101', fecha: '2026-03-10', ph: '3,55', av: '0.4' }, ctx());
    expect(r.errores).toEqual([]);
    expect(r.analisis).toMatchObject({ lote: 101, ph: 3.55, av: 0.4, etanol: null });
    expect(r.avisos).toEqual([]);
  });
  it('rechaza lote que no existe, sin lote, sin fecha o sin mediciones', () => {
    expect(validarAnalisisSuelto({ lote: '999', fecha: '2026-03-10', ph: 3.5 }, ctx()).errores[0]).toMatch(/no existe/);
    expect(validarAnalisisSuelto({ lote: '', fecha: '2026-03-10', ph: 3.5 }, ctx()).errores[0]).toMatch(/Falta el lote/);
    expect(validarAnalisisSuelto({ lote: '101', fecha: '', ph: 3.5 }, ctx()).errores[0]).toMatch(/fecha/);
    expect(validarAnalisisSuelto({ lote: '101', fecha: '2026-03-10' }, ctx()).errores[0]).toMatch(/al menos una/);
  });
  it('rangos: error de tipeo no entra, NO OK solo avisa, AV -999 pasa', () => {
    const tipeo = validarAnalisisSuelto({ lote: '101', fecha: '2026-03-10', ph: '35' }, ctx());
    expect(tipeo.errores[0]).toMatch(/pH 35 está fuera de lo razonable/);
    expect(tipeo.analisis).toBeNull();
    const nook = validarAnalisisSuelto({ lote: '101', fecha: '2026-03-10', ph: '4.2', av: '1.2' }, ctx());
    expect(nook.errores).toEqual([]);
    expect(nook.avisos).toHaveLength(2);
    expect(validarAnalisisSuelto({ lote: '101', fecha: '2026-03-10', av: '-999' }, ctx()).errores).toEqual([]);
    expect(validarAnalisisSuelto({ lote: '101', fecha: '2026-03-10', ph: 'abc' }, ctx()).errores[0]).toMatch(/no es un número/);
    expect(validarAnalisisSuelto({ lote: '101', fecha: '2026-13-45', ph: 3.5 }, ctx()).errores[0]).toMatch(/fecha/);
  });
  it('detecta repetido', () => {
    const r = validarAnalisisSuelto({ lote: '101', fecha: '2026-03-10', ph: '3.6' }, ctx({ existentes: [fila({ etanol: null, av: null, gluc: null, malico: null, at: null, azucar: null, so2l: null })] }));
    expect(r.repetido).toBe(true);
  });
});

describe('degustación sin desmarque accidental', () => {
  it('tocar el estado ya elegido no hace nada', () => {
    const degs = [];
    expect(fijarEstado(degs, 7, 3, 'ok', '2026-03-01').cambio).toBe(true);
    const otra = fijarEstado(degs, 7, 3, 'ok', '2026-03-01');
    expect(otra.cambio).toBe(false);
    expect(degs).toHaveLength(1);
    expect(degs[0].estado).toBe('ok');
  });
  it('cambiar de OK a NO OK sí cambia, y se puede deshacer', () => {
    const degs = [];
    fijarEstado(degs, 7, 3, 'ok', '2026-03-01');
    const r = fijarEstado(degs, 7, 3, 'nook', null);
    expect(degs[0].estado).toBe('nook');
    restaurar(degs, 7, 3, r.previo);
    expect(degs[0].estado).toBe('ok');
  });
  it('Quitar es explícito, poda la fila vacía y se deshace', () => {
    const degs = [];
    const a = fijarEstado(degs, 7, 3, 'ok', '2026-03-01');
    const q = quitarEstado(degs, 7, 3);
    expect(q.cambio).toBe(true);
    expect(degs).toHaveLength(0);
    restaurar(degs, 7, 3, q.previo);
    expect(degs[0].estado).toBe('ok');
    expect(a.previo).toBeNull();
    expect(quitarEstado([], 1, 1).cambio).toBe(false);
  });
  it('quitar NO OK limpia el motivo pero conserva el comentario', () => {
    const degs = [{ lote: 7, mes: 3, fecha: null, comentario: 'reducido', estado: 'nook', motivo: 'AV', motivo_detalle: '' }];
    quitarEstado(degs, 7, 3);
    expect(degs).toHaveLength(1);
    expect(degs[0]).toMatchObject({ estado: null, motivo: null, comentario: 'reducido' });
  });
  it('OK masivo: solo los sin degustar, nunca pisa un NO OK, y se deshace', () => {
    const degs = [{ lote: 2, mes: 3, fecha: null, comentario: '', estado: 'nook', motivo: 'AV', motivo_detalle: '' }];
    const plan = planOkMasivo(degs, [1, 2, 3], 3);
    expect(plan.aMarcar).toEqual([1, 3]);
    expect(plan.omitidos).toEqual([2]);
    const res = marcarOkMasivo(degs, [1, 2, 3], 3, '2026-03-05');
    expect(res.n).toBe(2);
    expect(degs.find(d => d.lote === 2).estado).toBe('nook');
    expect(degs.filter(d => d.estado === 'ok')).toHaveLength(2);
    deshacerMasivo(degs, 3, res.previos);
    expect(degs).toHaveLength(1);
    expect(degs[0].estado).toBe('nook');
  });
  it('resumen de lotes', () => {
    expect(resumenLotes([1, 2, 3])).toBe('1, 2, 3');
    expect(resumenLotes(Array.from({ length: 15 }, (_, i) => i + 1))).toMatch(/y 3 más$/);
  });
});
