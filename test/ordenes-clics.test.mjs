import { describe, it, expect } from 'vitest';
import { filtrar, cuandoEfectivo, contarCuando, ordenarUrgencia, finDeSemana, limiteCuando, esAtrasada,
         puedeEjecutarDesdeLista, textoEjecutar, estadoDeURL, urlDeEstado, hayFiltros, ESTADO_LIMPIO } from '../public/ordenes/js/lista.js';
import { accionEnter } from '../public/ordenes/js/catalogo.js';
import { aplicar, opDeshacerQuitar, avisoQuitar } from '../public/ordenes/js/guia.js';
import { accesosRapidos, accionDeAlerta, sumarUso } from '../public/ordenes/js/portal-accesos.js';

const HOY = '2026-11-30';   // lunes
const O = (id, fecha, x = {}) => ({ modulo: 'lotes', id, tipo: 'traslado', numero: id, fecha, estado: 'pendiente', lotes: [], emitio: 'Ana', ...x });
const LISTA = [
  O('futura', '2026-12-20'), O('hoy2', HOY), O('vieja', '2026-11-10'), O('semana', '2026-12-04'),
  O('ayer', '2026-11-29'), O('hoy1', HOY, { numero: '0001' }), O('sinfecha', ''),
];
const ids = r => r.map(o => o.id);

describe('O1 · Pendientes: filtro por defecto y orden por urgencia', () => {
  it('abre en "hoy" cuando no hay nada elegido ni recordado', () => {
    expect(cuandoEfectivo({ ...ESTADO_LIMPIO, v: 'pendientes' }, '')).toBe('hoy');
  });
  it('recuerda la última elección y la URL manda sobre lo recordado', () => {
    expect(cuandoEfectivo({ ...ESTADO_LIMPIO, v: 'pendientes' }, 'semana')).toBe('semana');
    expect(cuandoEfectivo({ ...ESTADO_LIMPIO, v: 'pendientes', cuando: 'todas' }, 'semana')).toBe('todas');
    expect(cuandoEfectivo({ ...ESTADO_LIMPIO, v: 'pendientes' }, 'basura')).toBe('hoy');
  });
  it('Historial no se recorta', () => {
    expect(cuandoEfectivo({ ...ESTADO_LIMPIO, v: 'historial' }, 'hoy')).toBe('todas');
  });
  it('buscar un N°, lote o fecha levanta el recorte (no se esconde lo buscado)', () => {
    for (const k of ['n', 'numeros', 'lote', 'q', 'desde', 'hasta', 'fechas'])
      expect(cuandoEfectivo({ ...ESTADO_LIMPIO, v: 'pendientes', [k]: 'x' }, 'hoy')).toBe('todas');
  });
  it('"hoy" trae lo atrasado y lo de hoy, no lo futuro; lo sin fecha no se esconde', () => {
    expect(ids(filtrar(LISTA, { vista: 'pendientes', cuando: 'hoy', hoy: HOY })).sort())
      .toEqual(['ayer', 'hoy1', 'hoy2', 'sinfecha', 'vieja']);
  });
  it('"semana" llega hasta el domingo; "todas" no recorta', () => {
    expect(finDeSemana(HOY)).toBe('2026-12-06');
    expect(finDeSemana('2026-12-06')).toBe('2026-12-06');
    expect(ids(filtrar(LISTA, { vista: 'pendientes', cuando: 'semana', hoy: HOY }))).toContain('semana');
    expect(ids(filtrar(LISTA, { vista: 'pendientes', cuando: 'semana', hoy: HOY }))).not.toContain('futura');
    expect(filtrar(LISTA, { vista: 'pendientes', cuando: 'todas', hoy: HOY })).toHaveLength(LISTA.length);
    expect(limiteCuando('hoy', 'no-es-fecha')).toBe('');
  });
  it('los números de los botones', () => {
    expect(contarCuando(LISTA, HOY)).toEqual({ hoy: 5, semana: 6, todas: 7 });
  });
  it('orden por urgencia: atrasadas (la más vieja primero), hoy, próximas, sin fecha', () => {
    expect(ids(ordenarUrgencia(LISTA, HOY))).toEqual(['vieja', 'ayer', 'hoy1', 'hoy2', 'semana', 'futura', 'sinfecha']);
  });
  it('esAtrasada solo para pendientes con fecha pasada', () => {
    expect(esAtrasada(O('a', '2026-11-01'), HOY)).toBe(true);
    expect(esAtrasada(O('a', HOY), HOY)).toBe(false);
    expect(esAtrasada(O('a', '2026-11-01', { estado: 'ejecutada' }), HOY)).toBe(false);
  });
  it('"cuando" va a la URL y vuelve, y no cuenta como filtro', () => {
    const e = { ...ESTADO_LIMPIO, v: 'pendientes', cuando: 'semana' };
    expect(urlDeEstado(e)).toContain('cuando=semana');
    expect(estadoDeURL('?v=pendientes&cuando=semana').cuando).toBe('semana');
    expect(hayFiltros(e)).toBe(false);
  });
  it('sin cuando/hoy, filtrar se comporta como siempre', () => {
    expect(filtrar(LISTA, { vista: 'pendientes' })).toHaveLength(LISTA.length);
  });
});

describe('O2 · ✓ Ejecutada desde la fila', () => {
  const ROLES = { lotes: 'editor' };
  const otra = O('x', HOY, { modulo: 'otras', numero: '0873', tipo: 'filtrado' });
  it('solo las "otras" pendientes, y solo con rol de editor/admin', () => {
    expect(puedeEjecutarDesdeLista(otra, ROLES)).toBe(true);
    expect(puedeEjecutarDesdeLista(otra, { lotes: 'lector' })).toBe(false);
    expect(puedeEjecutarDesdeLista({ ...otra, estado: 'ejecutada' }, ROLES)).toBe(false);
    expect(puedeEjecutarDesdeLista({ ...otra, modulo: 'lotes' }, ROLES)).toBe(false);
  });
  it('la confirmación nombra la OT', () => {
    const t = textoEjecutar(otra, 'Filtrado');
    expect(t).toContain('0873');
    expect(t).toContain('Filtrado');
  });
});

describe('O3 · ✕ en la guía: Deshacer repone en el mismo lugar', () => {
  const base = () => ({ emitio: '', recibio: '', hechas: [], renglones: [
    { id: 'a', tipo: 'tarea', texto: 'Lavar' }, { id: 'b', tipo: 'nota', texto: 'Aviso' },
    { id: 'c', tipo: 'tarea', texto: 'Mechar' }, { id: 'o', tipo: 'orden', ref: 'lotes:ot-1' }] });
  const orden = g => g.renglones.map(r => r.id).join('');
  it('quitar y deshacer deja la guía igual (tarea del medio)', () => {
    const g = base();
    const des = opDeshacerQuitar(g, 'b');
    const sin = aplicar(g, { op: 'quitar', id: 'b' });
    expect(orden(sin)).toBe('aco');
    expect(aplicar(sin, des)).toEqual(g);
  });
  it('repone la primera, la última y conserva el texto y el tipo', () => {
    for (const id of ['a', 'c']){
      const g = base();
      expect(aplicar(aplicar(g, { op: 'quitar', id }), opDeshacerQuitar(g, id))).toEqual(g);
    }
  });
  it('una orden solo se oculta: deshacer la vuelve a mostrar en su sitio', () => {
    const g = base();
    const sin = aplicar(g, { op: 'quitar', id: 'o' });
    expect(sin.renglones.find(r => r.id === 'o').oculta).toBe(true);
    expect(opDeshacerQuitar(g, 'o')).toEqual({ op: 'mostrar', id: 'o' });
    expect(aplicar(sin, { op: 'mostrar', id: 'o' }).renglones.find(r => r.id === 'o').oculta).toBe(false);
  });
  it('reponer es idempotente y tolera que la guía haya cambiado', () => {
    const g = base();
    const des = opDeshacerQuitar(g, 'c');
    expect(aplicar(g, des)).toEqual(g);                       // ya está: no se duplica
    const corta = { ...g, renglones: [g.renglones[0]] };
    expect(orden(aplicar(corta, des))).toBe('ac');            // lugar fuera de rango: al final
  });
  it('opDeshacerQuitar de algo inexistente es null; el aviso dice qué se quitó', () => {
    expect(opDeshacerQuitar(base(), 'zz')).toBe(null);
    expect(avisoQuitar({ tipo: 'tarea' })).toBe('Tarea quitada');
    expect(avisoQuitar({ tipo: 'nota' })).toBe('Nota quitada');
    expect(avisoQuitar({ tipo: 'orden' })).toMatch(/oculta/);
  });
});

describe('O4 · Enter en el buscador de Nueva orden', () => {
  it('un solo resultado: abre', () => expect(accionEnter({ total: 1, confirmado: false })).toBe('abrir'));
  it('varios: el primer Enter solo resalta', () => expect(accionEnter({ total: 4, confirmado: false })).toBe('resaltar'));
  it('varios y ya elegido (↑ ↓ o segundo Enter): abre', () => expect(accionEnter({ total: 4, confirmado: true })).toBe('abrir'));
  it('sin resultados: nada', () => expect(accionEnter({ total: 0, confirmado: true })).toBe('nada'));
});

describe('Portal · accesos rápidos y acción de cada alerta', () => {
  const OPERARIO = { prensas: 'editor', lotes: 'editor', barriles: 'editor', vendimia: 'editor' };
  it('un editor ve los cuatro accesos pedidos', () => {
    const n = accesosRapidos(OPERARIO).map(a => a.nombre);
    for (const x of ['Órdenes de hoy', 'Cargar análisis', 'Llenado de barricas', 'Precargar lote']) expect(n).toContain(x);
    expect(accesosRapidos(OPERARIO)[0].href).toBe('/ordenes/?v=pendientes&cuando=hoy');
  });
  it('un lector solo ve atajos que no escriben', () => {
    const n = accesosRapidos({ lotes: 'lector', barriles: 'lector' }).map(a => a.nombre);
    expect(n).toEqual(['Órdenes de hoy', 'Dónde está un barril']);
  });
  it('sin ningún rol no hay accesos', () => expect(accesosRapidos({})).toEqual([]));
  it('los más usados suben', () => {
    let u = {}; for (let i = 0; i < 3; i++) u = sumarUso(u, 'precargar-lote');
    expect(accesosRapidos(OPERARIO, u)[0].nombre).toBe('Precargar lote');
  });
  it('máximo 5 y solo enlaces internos', () => {
    const r = accesosRapidos(OPERARIO);
    expect(r.length).toBeLessThanOrEqual(5);
    for (const a of r) expect(a.href.startsWith('/')).toBe(true);
  });
  it('alerta de OT pendientes: "Ver pendientes de hoy" (para cualquier rol)', () => {
    const a = { modulo: 'ordenes', enlace: '/ordenes/?v=pendientes&modulo=lotes', titulo: '3 OT pendientes de Lotes' };
    expect(accionDeAlerta(a, { lotes: 'lector' })).toEqual({ texto: 'Ver pendientes de hoy', href: '/ordenes/?v=pendientes&modulo=lotes&cuando=hoy' });
  });
  it('alertas de Lotes: corrección de SO2, o cargar análisis; un lector no tiene acción', () => {
    expect(accionDeAlerta({ modulo: 'lotes', enlace: '/lotes/#tablero', titulo: '2 · SO₂ libre bajo' }, OPERARIO).texto).toBe('Armar corrección');
    expect(accionDeAlerta({ modulo: 'lotes', enlace: '/lotes/#tablero', titulo: '1 · Sin análisis' }, OPERARIO).texto).toBe('Cargar análisis');
    expect(accionDeAlerta({ modulo: 'lotes', enlace: '/lotes/#tablero', titulo: '2 · SO₂ libre bajo' }, { lotes: 'lector' })).toBe(null);
  });
  it('cada módulo con alertas tiene su acción', () => {
    const t = (modulo, titulo) => accionDeAlerta({ modulo, enlace: '/x/', titulo }, OPERARIO);
    expect(t('prensas', '2 análisis vencidos').texto).toBe('Cargar análisis');
    expect(t('barriles', '1 pedido de rótulos sin imprimir').texto).toBe('Imprimir rótulos');
    expect(t('vendimia', '1 OT bloqueada').texto).toBe('Revisar bloqueadas');
    expect(accionDeAlerta({ modulo: 'zzz', enlace: '/x/' }, OPERARIO)).toBe(null);
  });
});
