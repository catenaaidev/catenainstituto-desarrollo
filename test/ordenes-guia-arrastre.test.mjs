/** Reordenar la Guía arrastrando: dónde cae el renglón y cómo queda el orden
 *  (con mouse, dedo y teclado el resultado es la misma operación `mover-a`/`mover`). */
import { describe, it, expect } from 'vitest';
import { destinoDeSoltado } from '../public/ordenes/js/guia-arrastre.js';
import { guiaVacia, aplicar } from '../public/ordenes/js/guia.js';

const filas = [{ id: 'a', top: 0, height: 40 }, { id: 'b', top: 40, height: 40 }, { id: 'c', top: 80, height: 40 }];
const G = (...ids) => ({ ...guiaVacia(), renglones: ids.map(id => ({ id, tipo: 'tarea', texto: id })) });
const orden = g => g.renglones.map(r => r.id);

describe('destinoDeSoltado', () => {
  it('en la mitad de arriba de un renglón: antes de él', () => {
    expect(destinoDeSoltado(filas, 45, 'a')).toEqual({ destino: 'b', posicion: 'antes' });
  });
  it('en la mitad de abajo del que sigue: después de él', () => {
    expect(destinoDeSoltado(filas, 75, 'a')).toEqual({ destino: 'c', posicion: 'antes' });
    expect(destinoDeSoltado(filas, 119, 'a')).toEqual({ destino: 'c', posicion: 'despues' });
  });
  it('más allá del último: después del último (que no sea el mismo que se arrastra)', () => {
    expect(destinoDeSoltado(filas, 500, 'a')).toEqual({ destino: 'c', posicion: 'despues' });
    expect(destinoDeSoltado(filas, 500, 'c')).toEqual({ destino: 'b', posicion: 'despues' });
  });
  it('arriba de todo: antes del primero', () => {
    expect(destinoDeSoltado(filas, -30, 'c')).toEqual({ destino: 'a', posicion: 'antes' });
  });
  it('un solo renglón: nada que hacer', () => {
    expect(destinoDeSoltado([filas[0]], 10, 'a')).toBeNull();
    expect(destinoDeSoltado([], 10, 'a')).toBeNull();
  });
});

describe('el orden resultante', () => {
  it('soltar c antes de a lo sube al principio', () => {
    const d = destinoDeSoltado(filas, -5, 'c');
    expect(orden(aplicar(G('a', 'b', 'c'), { op: 'mover-a', id: 'c', ...d }))).toEqual(['c', 'a', 'b']);
  });
  it('soltar a al final lo baja', () => {
    const d = destinoDeSoltado(filas, 500, 'a');
    expect(orden(aplicar(G('a', 'b', 'c'), { op: 'mover-a', id: 'a', ...d }))).toEqual(['b', 'c', 'a']);
  });
  it('es relativo a un renglón: si otro agregó uno antes (409 + re-aplicar) cae en el lugar correcto', () => {
    const delOtro = G('x', 'a', 'b', 'c');   // el servidor ya tiene un renglón nuevo arriba
    expect(orden(aplicar(delOtro, { op: 'mover-a', id: 'c', destino: 'b', posicion: 'antes' }))).toEqual(['x', 'a', 'c', 'b']);
  });
  it('teclado: ↑ / ↓ mueve un lugar y en los extremos no hace nada', () => {
    expect(orden(aplicar(G('a', 'b', 'c'), { op: 'mover', id: 'b', delta: -1 }))).toEqual(['b', 'a', 'c']);
    expect(orden(aplicar(G('a', 'b', 'c'), { op: 'mover', id: 'c', delta: 1 }))).toEqual(['a', 'b', 'c']);
  });
  it('un renglón de orden de otro módulo que no se ve no se puede usar de destino', () => {
    const g = { ...guiaVacia(), renglones: [{ id: 'a', tipo: 'tarea', texto: 'a' }, { id: 'o1', tipo: 'orden', ref: 'prensas:1' }, { id: 'c', tipo: 'tarea', texto: 'c' }] };
    expect(orden(aplicar(g, { op: 'mover-a', id: 'c', destino: 'o1', posicion: 'antes' }, ['lotes']))).toEqual(['a', 'o1', 'c']);
  });
});
