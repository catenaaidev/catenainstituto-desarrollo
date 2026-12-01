/**
 * Etapa "clics": cambio de modo con barricas cargadas, validación de la OT y
 * bloqueo de impresión de rótulos sin color. Importa los archivos que sirve la
 * página (scripts clásicos colgados de globalThis), no una copia.
 */
import { describe, it, expect } from 'vitest';
import '../public/barriles/js/escaner-reglas.js';
import '../public/insumos/js/ot.js';

const { escPlanCambioModo, otClave, otValidar, otSugerencias, otAviso, otPideConfirmar, rotPlanImpresion } = globalThis;
const NOM = { llenado: 'Llenado', vaciado: 'Vaciado' };

describe('cambio de modo', () => {
  it('sin barricas se cambia sin preguntar', () => {
    expect(escPlanCambioModo({ tipo: 'llenado', codigos: [] }, 'vaciado', NOM).accion).toBe('aplicar');
    expect(escPlanCambioModo({ tipo: null, codigos: [] }, 'llenado', NOM).accion).toBe('aplicar');
  });
  it('el mismo modo no hace nada', () => {
    expect(escPlanCambioModo({ tipo: 'llenado', codigos: ['1'] }, 'llenado', NOM).accion).toBe('nada');
  });
  it('con barricas cargadas pregunta con la cuenta', () => {
    const p = escPlanCambioModo({ tipo: 'llenado', codigos: ['1', '2', '3'] }, 'vaciado', NOM);
    expect(p.accion).toBe('confirmar');
    expect(p.texto).toBe('Tenés 3 barricas cargadas como Llenado: ¿pasarlas a Vaciado?');
    expect(escPlanCambioModo({ tipo: 'llenado', codigos: ['1'] }, 'vaciado', NOM).texto).toContain('1 barrica cargada');
  });
});

describe('validación de la OT', () => {
  const lista = [
    { numero: 'OT-617', estado: 'pendiente', lotes: ['26124'] },
    { numero: '0618', estado: 'emitida' },
    { numero: 'OT-617', estado: 'pendiente' },
  ];
  it('OT-617, ot 617 y 0617 son la misma', () => {
    expect(otClave('OT-617')).toBe('617');
    expect(otClave(' ot 0617 ')).toBe('617');
    expect(otClave('')).toBe('');
  });
  it('encuentra, no encuentra y distingue sin lista', () => {
    expect(otValidar('617', lista).estado).toBe('ok');
    expect(otValidar('999', lista).estado).toBe('desconocida');
    expect(otValidar('', lista).estado).toBe('vacia');
    expect(otValidar('617', null).estado).toBe('sin-lista');
  });
  it('solo una OT inexistente con lista pide confirmación; sin lista solo avisa', () => {
    expect(otPideConfirmar(otValidar('999', lista))).toBe(true);
    expect(otPideConfirmar(otValidar('617', lista))).toBe(false);
    expect(otPideConfirmar(otValidar('999', null))).toBe(false);
    expect(otAviso(otValidar('999', null))).toContain('OT no encontrada');
    expect(otAviso(otValidar('617', lista))).toBe('');
  });
  it('sugiere solo pendientes y sin repetir', () => {
    expect(otSugerencias(lista).map((o) => o.numero)).toEqual(['OT-617']);
    expect(otSugerencias(null)).toEqual([]);
  });
  it('Insumos aplica la misma regla', () => {
    const I = globalThis.InsumosOT;
    expect(I.otClave('OT-0617')).toBe(otClave('OT-0617'));
    expect(I.otPideConfirmar('999', lista)).toBe(true);
    expect(I.otPideConfirmar('617', lista)).toBe(false);
    expect(I.otPideConfirmar('999', null)).toBe(false);
    expect(I.otSugerencias(lista).length).toBe(1);
  });
});

describe('diálogo con datos sin guardar (Insumos)', () => {
  const { hayDatosSinGuardar } = globalThis.InsumosOT;
  it('igual al inicial no pregunta; algo tipeado sí', () => {
    expect(hayDatosSinGuardar({ cant: '', fecha: '2026-12-01' }, { cant: '', fecha: '2026-12-01' })).toBe(false);
    expect(hayDatosSinGuardar({ cant: '' }, { cant: '5' })).toBe(true);
    expect(hayDatosSinGuardar({ cant: '5' }, { cant: '' })).toBe(true);
  });
});

describe('rótulos: no se imprime sin color', () => {
  const ok = { lote: '26124', estado: 'ok', organico: true };
  it('lote conocido: imprime con su color', () => {
    expect(rotPlanImpresion('26124', ok, null)).toEqual({ puede: true, color: 'verde' });
    expect(rotPlanImpresion('26124', { ...ok, organico: false }, null).color).toBe('blanca');
  });
  it('buscando: espera', () => {
    expect(rotPlanImpresion('26124', { lote: '26124', estado: 'buscando' }, null).puede).toBe(false);
    expect(rotPlanImpresion('26124', null, null).puede).toBe(false);
  });
  it('"¿Verde o blanca?" bloquea hasta elegir, y la elección es de ese lote', () => {
    const no = { lote: '777', estado: 'no' };
    const p = rotPlanImpresion('777', no, null);
    expect(p.puede).toBe(false);
    expect(p.motivo).toContain('falta elegir el color');
    expect(rotPlanImpresion('777', { lote: '777', estado: 'error' }, null).puede).toBe(false);
    expect(rotPlanImpresion('777', no, { lote: '777', color: 'verde' })).toEqual({ puede: true, color: 'verde' });
    expect(rotPlanImpresion('777', no, { lote: '888', color: 'verde' }).puede).toBe(false);
  });
  it('sin lote no imprime', () => {
    expect(rotPlanImpresion('', null, null).puede).toBe(false);
  });
});
