/** Recorridos guiados (shared/demo.js + shared/demos.js): la lógica pura y que
 *  cada selector de los recorridos exista en el HTML de su pantalla. Va en
 *  .mjs: importa .js clásicos sin tipos. */
import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import '../public/shared/demo.js';
import '../public/shared/demos.js';

const D = globalThis.CIWDemo;
const DEF = globalThis.CIWDemosDef;

const memoria = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };

describe('demo: lógica pura', () => {
  it('filtra los pasos cuyo elemento no existe y deja los de presentación', () => {
    const pasos = [{ titulo: 'a' }, { el: '#x' }, { el: '#y' }];
    const r = D.filtrarPasos(pasos, (p) => p.el === '#y');
    expect(r.map((p) => p.el ?? p.titulo)).toEqual(['a', '#y']);
  });
  it('navega con vecinos y no se sale de los extremos', () => {
    expect(D.indiceVecino(0, 1, 3)).toBe(1);
    expect(D.indiceVecino(2, 1, 3)).toBe(-1);
    expect(D.indiceVecino(0, -1, 3)).toBe(-1);
    expect(D.indiceVecino(2, -1, 3)).toBe(1);
  });
  it('elige el primer elemento visible', () => {
    expect(D.elegirVisible([1, 2, 3], (n) => n > 1)).toBe(2);
    expect(D.elegirVisible([1], (n) => n > 1)).toBeNull();
  });
  it('recuerda lo visto y avisa si queda algo pendiente', () => {
    const s = memoria();
    const recs = [{ id: 'a' }, { id: 'b' }];
    expect(D.leerVisto(s, 'prensas', 'a')).toBe(false);
    expect(D.hayPendientes(s, 'prensas', recs)).toBe(true);
    D.marcarVisto(s, 'prensas', 'a');
    expect(D.leerVisto(s, 'prensas', 'a')).toBe(true);
    expect(D.leerVisto(s, 'lotes', 'a')).toBe(false);
    D.marcarVisto(s, 'prensas', 'b');
    expect(D.hayPendientes(s, 'prensas', recs)).toBe(false);
  });
  it('si el almacenamiento falla no rompe', () => {
    const roto = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } };
    expect(D.leerVisto(roto, 'p', 'a')).toBe(false);
    expect(D.marcarVisto(roto, 'p', 'a')).toBe(false);
    expect(D.leerVisto(null, 'p', 'a')).toBe(false);
  });
  it('reconoce la pantalla por la ruta', () => {
    expect(D.pantallaDeRuta('/')).toBe('menu');
    expect(D.pantallaDeRuta('/prensas/')).toBe('prensas');
    expect(D.pantallaDeRuta('/lotes/index.html')).toBe('lotes');
    expect(D.pantallaDeRuta('/insumos')).toBe('insumos');
    expect(D.pantallaDeRuta('/admin.html')).toBeNull();
  });
});

// Pantallas con HTML estático donde se puede verificar el selector. Órdenes no:
// su enganche queda para después.
const HTML = { menu: 'index.html', prensas: 'prensas/index.html', lotes: 'lotes/index.html', barriles: 'barriles/index.html',
  inventario: 'inventario/index.html', vendimia: 'vendimia/index.html', insumos: 'insumos/index.html', etiquetas: 'etiquetas/index.html' };

/** Cada pieza del selector (#id, .clase, [attr="v"]) aparece en el HTML. No es
 *  un motor de CSS: alcanza para cazar un selector inventado o renombrado. */
function faltantes(sel, html) {
  const malos = [];
  const clases = new Set((html.match(/class=["'][^"']*/g) || []).flatMap((m) => m.slice(7).split(/\s+/)));
  for (const parte of sel.split(',')) {
    for (const [, id] of parte.matchAll(/#([\w-]+)/g)) if (!new RegExp(`id=["']${id}["']`).test(html)) malos.push('#' + id);
    for (const [, c] of parte.matchAll(/\.([\w-]+)/g)) if (!clases.has(c)) malos.push('.' + c);
    for (const [, a, v] of parte.matchAll(/\[([\w-]+)(?:=["']([^"']*)["'])?\]/g)) {
      const ok = v === undefined ? html.includes(a) : html.includes(`${a}="${v}"`);
      if (!ok) malos.push(`[${a}${v === undefined ? '' : `="${v}"`}]`);
    }
  }
  return malos;
}

describe('demos: definición', () => {
  it('cada recorrido tiene id, título y pasos con título y texto', () => {
    for (const [pantalla, recs] of Object.entries(DEF)) {
      expect(recs.length, pantalla).toBeGreaterThan(0);
      const ids = new Set();
      for (const r of recs) {
        expect(D.recorridoValido(r), `${pantalla}/${r.id}`).toBe(true);
        expect(ids.has(r.id), `id repetido ${pantalla}/${r.id}`).toBe(false);
        ids.add(r.id);
      }
    }
  });
  it('cubre las pantallas pedidas', () => {
    for (const p of [...Object.keys(HTML), 'ordenes']) expect(DEF[p], p).toBeTruthy();
  });
  for (const [pantalla, archivo] of Object.entries(HTML)) {
    it(`${pantalla}: los selectores existen en ${archivo}`, () => {
      const html = env.DEMO_HTML[archivo];
      expect(html.length, 'no se pudo leer ' + archivo).toBeGreaterThan(100);
      for (const r of DEF[pantalla]) {
        for (const p of r.pasos) {
          for (const sel of [p.el, p.clic].filter(Boolean)) {
            expect(faltantes(sel, html), `${pantalla}/${r.id}: ${sel}`).toEqual([]);
          }
        }
      }
    });
  }
});
