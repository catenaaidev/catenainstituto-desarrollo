import { describe, it, expect } from 'vitest';
import { grafoLinaje, buscarLotes, linajeDe, arbolLinaje, contarArbol } from '../public/lotes/js/linaje-vista.js';
import { grafo as grafoServidor } from '../src/lotes/motores/linaje';

const datos = {
  lotes: [{ lote: 26001 }, { lote: 26002 }, { lote: 26003 }, { lote: 26004 }],
  movimientos: [
    { tipo: 'traspaso', lote: '26001', lote_destino: '26003', fecha: '2026-10-01', litros: 1000, ot: '0901' },
    { tipo: 'traspaso', lote: '26002', lote_destino: '26003', fecha: '2026-10-01', litros: 500, ot: '0901' },
    { tipo: 'traspaso', lote: '26003', lote_destino: '26004', fecha: '2026-10-05', litros: 1400, ot: '0902' },
    { tipo: 'traspaso', lote: '26003', lote_destino: '26009', fecha: '2026-10-06', litros: 100, estado: 'pendiente' },
    { tipo: 'salida', lote: '26004', destino_externo: 'Embotellado', fecha: '2026-11-01', litros: 900 },
    { tipo: 'trasiego', lote: '26003', vasija_origen: 'T 201', vasija_destino: 'T 214', fecha: '2026-10-03', litros: 1500, ot: '0950' },
  ],
};

describe('linaje-vista', () => {
  it('arma las mismas aristas que el motor del servidor (padres, hijos, salidas)', () => {
    const c = grafoLinaje(datos), s = grafoServidor(datos);
    expect([...c.keys()].sort()).toEqual([...s.keys()].sort());
    for (const [l, n] of s) {
      const m = c.get(l);
      const k = a => a.map(x => [x.lote ?? x.destino, x.fecha, x.litros]);
      expect(k(m.padres), l).toEqual(k(n.padres));
      expect(k(m.hijos), l).toEqual(k(n.hijos));
      expect(k(m.salidas), l).toEqual(k(n.salidas));
    }
  });
  it('un pendiente no arma arista; el trasiego queda en el lote', () => {
    const g = grafoLinaje(datos);
    expect(g.has('26009')).toBe(false);
    expect(linajeDe(g, '26003').trasiegos).toEqual([{ fecha: '2026-10-03', litros: 1500, desde: 'T 201', hasta: 'T 214', ot: '0950', tipo: 'trasiego' }]);
  });
  it('corte (2 padres) y division (2 hijos)', () => {
    const g = grafoLinaje(datos);
    expect(linajeDe(g, '26003')).toMatchObject({ esCorte: true, esDivision: false });
    expect(linajeDe(g, '26001')).toMatchObject({ esCorte: false, esDivision: false });
    expect(linajeDe(g, 'nada')).toBeNull();
  });
  it('busca por texto y arma los arboles hacia los dos lados', () => {
    const g = grafoLinaje(datos);
    expect(buscarLotes(g, '2600')).toEqual(['26001', '26002', '26003', '26004']);
    expect(buscarLotes(g, '')).toEqual([]);
    const desc = arbolLinaje(g, '26001', 'descendientes');
    expect(desc.hijos[0].lote).toBe('26003');
    expect(desc.hijos[0].hijos[0].lote).toBe('26004');
    expect(contarArbol(desc)).toBe(2);
    const anc = arbolLinaje(g, '26004', 'ancestros');
    expect(anc.hijos[0].hijos.map(x => x.lote)).toEqual(['26001', '26002']);
    expect(contarArbol(anc)).toBe(3);
  });
  it('un ciclo no cuelga el arbol', () => {
    const g = grafoLinaje({ lotes: [], movimientos: [
      { tipo: 'traspaso', lote: 'A', lote_destino: 'B', fecha: '1' }, { tipo: 'traspaso', lote: 'B', lote_destino: 'A', fecha: '2' }] });
    const t = arbolLinaje(g, 'A', 'descendientes');
    expect(t.hijos[0].hijos[0]).toMatchObject({ lote: 'A', repetido: true });
  });
});
