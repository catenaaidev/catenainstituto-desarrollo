import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import worker from '../src/index';
import { TIPOS_OTRAS, validarDatos } from '../src/ordenes/otras';

const BASE = 'https://catenainstitute.example';
const EDITOR = 'editor-otras@catenawines.com';
const LECTOR = 'lector-otras@catenawines.com';
const SIN_ROL = 'barriles-otras@catenawines.com';

async function pedir(ruta: string, email?: string, body?: unknown) {
  const headers: Record<string, string> = {};
  if (email) headers['Cf-Access-Authenticated-User-Email'] = email;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(BASE + ruta, {
    method: body === undefined ? 'GET' : 'POST', headers, redirect: 'manual',
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}
const j = async (r: Response) => await r.json() as any;

const DATOS = { campos: { titulo: 'FRACCIONAMIENTO', linea: 'Della Toffola CIW' },
  tablas: { lotes: [{ lote: '26116', vasija: 'T50', botellas: '3', check: '' }, { lote: '26117', botellas: 2 }] } };
const nueva = (extra: Record<string, unknown> = {}) => ({ tipo: 'fraccionamiento', fecha: '2026-11-30', emitio: 'Oriana', datos: DATOS, ...extra });

beforeAll(async () => {
  const p = (e: string, m: string, r: string) =>
    env.DB.prepare('INSERT OR REPLACE INTO perfiles (email, modulo, rol, nombre) VALUES (?, ?, ?, ?)').bind(e, m, r, 'X').run();
  await p(EDITOR, 'lotes', 'editor');
  await p(LECTOR, 'prensas', 'lector');
  await p(SIN_ROL, 'barriles', 'admin');
  await env.DB.prepare('INSERT OR REPLACE INTO documento (modulo, version, json, autor, guardado) VALUES (?, ?, ?, ?, ?)')
    .bind('lotes', 1, JSON.stringify({ movimientos: [{ id: 'm1', ot: '0870' }], ordenes_trabajo: [] }), 't', '2026-11-04').run();
});
beforeEach(async () => { await env.DB.prepare('DELETE FROM ordenes_otras').run(); });

describe('OT otras: crear', () => {
  it('sin sesión 401; sin rol en prensas ni lotes 403; lector no puede crear', async () => {
    expect((await pedir('/ordenes/api/otras', undefined, nueva())).status).toBe(401);
    expect((await pedir('/ordenes/api/otras', SIN_ROL, nueva())).status).toBe(403);
    expect((await pedir('/ordenes/api/otras', LECTOR, nueva())).status).toBe(403);
  });
  it('crea pendiente con el siguiente N° libre de la serie principal (cuenta el 0870 de Lotes)', async () => {
    const r = await pedir('/ordenes/api/otras', EDITOR, nueva());
    expect(r.status).toBe(200);
    const o = await j(r);
    expect(o.numero).toBe('0871');
    const d = await j(await pedir('/ordenes/api/otras?id=' + o.id, LECTOR));
    expect(d.estado).toBe('pendiente');
    expect(d.datos.tablas.lotes[1].botellas).toBe('2');   // los números se guardan como texto
    expect(d.puedeEditar).toBe(false);
  });
  it('un N° pedido que ya está usado (por Lotes, o por otra OT) da 409 con el siguiente', async () => {
    const a = await pedir('/ordenes/api/otras', EDITOR, nueva({ numero: '0870' }));
    expect(a.status).toBe(409);
    expect((await j(a)).siguiente).toBe('0871');
    expect((await pedir('/ordenes/api/otras', EDITOR, nueva({ numero: '0900' }))).status).toBe(200);
    expect((await pedir('/ordenes/api/otras', EDITOR, nueva({ numero: '0900' }))).status).toBe(409);
  });
  it('GET /numeros (serie principal) incluye los N° de las OT otras: no se duplican', async () => {
    await pedir('/ordenes/api/otras', EDITOR, nueva({ numero: '0905' }));
    const r = await j(await pedir('/ordenes/api/numeros?serie=principal', EDITOR));
    expect(r.numeros).toEqual(expect.arrayContaining([870, 905]));
    const b = await j(await pedir('/ordenes/api/numeros?serie=B', EDITOR));
    expect(b.numeros).not.toContain(905);
  });
  it('valida tipo, fecha, N° y forma de los datos', async () => {
    expect((await pedir('/ordenes/api/otras', EDITOR, nueva({ tipo: 'raro' }))).status).toBe(400);
    expect((await pedir('/ordenes/api/otras', EDITOR, nueva({ fecha: '30/11/2026' }))).status).toBe(400);
    expect((await pedir('/ordenes/api/otras', EDITOR, nueva({ numero: '87' }))).status).toBe(400);
    expect((await pedir('/ordenes/api/otras', EDITOR, nueva({ datos: { campos: { 'Mal Nombre': 'x' } } }))).status).toBe(400);
    expect((await pedir('/ordenes/api/otras', EDITOR, nueva({ datos: { tablas: { lotes: [{ lote: { a: 1 } }] } } }))).status).toBe(400);
    expect(validarDatos({ campos: { a: 'x'.repeat(1001) } }).ok).toBe(false);
    expect(validarDatos({ tablas: { t: new Array(301).fill({}) } }).ok).toBe(false);
  });
  it('los tipos del servidor son los del formulario', async () => {
    const { IDS_OTRAS } = await import('../public/ordenes/js/otras-def.js' as string) as { IDS_OTRAS: string[] };
    expect([...IDS_OTRAS].sort()).toEqual([...TIPOS_OTRAS].sort());
  });
});

describe('OT otras: editar, estados y eliminar', () => {
  async function crear() { return await j(await pedir('/ordenes/api/otras', EDITOR, nueva())); }

  it('guarda con la versión; con una vieja da 409 y manda la actual', async () => {
    const o = await crear();
    const r1 = await pedir('/ordenes/api/otras/guardar', EDITOR, { id: o.id, version: 1, fecha: '2026-12-01', emitio: 'Ana', datos: { campos: { titulo: 'Otro' }, tablas: {} } });
    expect(r1.status).toBe(200);
    expect((await j(r1)).version).toBe(2);
    const r2 = await pedir('/ordenes/api/otras/guardar', EDITOR, { id: o.id, version: 1, fecha: '2026-12-02', emitio: 'Ana', datos: { campos: {}, tablas: {} } });
    expect(r2.status).toBe(409);
    const c = await j(r2);
    expect(c.error).toBe('conflicto');
    expect(c.actual.fecha).toBe('2026-12-01');
    expect(c.actual.version).toBe(2);
  });
  it('cambiar el N° a uno usado: 409', async () => {
    const o = await crear();
    const r = await pedir('/ordenes/api/otras/guardar', EDITOR, { id: o.id, version: 1, numero: '0870', fecha: '2026-12-01', datos: { campos: {}, tablas: {} } });
    expect(r.status).toBe(409);
    expect((await j(r)).error).toBe('numero_en_uso');
  });
  it('pendiente → ejecutada: ya no se edita ni se elimina; anulada sí se elimina', async () => {
    const o = await crear();
    expect((await pedir('/ordenes/api/otras/estado', EDITOR, { id: o.id, estado: 'ejecutada', version: 1 })).status).toBe(200);
    const g = await pedir('/ordenes/api/otras/guardar', EDITOR, { id: o.id, version: 2, fecha: '2026-12-01', datos: { campos: {}, tablas: {} } });
    expect(g.status).toBe(409);
    expect((await j(g)).error).toBe('orden_cerrada');
    expect((await pedir('/ordenes/api/otras/eliminar', EDITOR, { id: o.id, version: 2 })).status).toBe(409);
    expect((await pedir('/ordenes/api/otras/estado', EDITOR, { id: o.id, estado: 'pendiente', version: 2 })).status).toBe(409);

    const p = await crear();
    expect((await pedir('/ordenes/api/otras/estado', EDITOR, { id: p.id, estado: 'anulada', version: 1 })).status).toBe(200);
    expect((await pedir('/ordenes/api/otras/estado', EDITOR, { id: p.id, estado: 'pendiente', version: 2 })).status).toBe(200);   // reabrir
    expect((await pedir('/ordenes/api/otras/eliminar', EDITOR, { id: p.id, version: 3 })).status).toBe(200);
    expect((await pedir('/ordenes/api/otras?id=' + p.id, EDITOR)).status).toBe(404);
  });
  it('un lector no cambia estados ni elimina', async () => {
    const o = await crear();
    expect((await pedir('/ordenes/api/otras/estado', LECTOR, { id: o.id, estado: 'ejecutada', version: 1 })).status).toBe(403);
    expect((await pedir('/ordenes/api/otras/eliminar', LECTOR, { id: o.id, version: 2 })).status).toBe(403);
  });
});

describe('OT otras: aparecen en Órdenes', () => {
  it('en /lista (Pendientes e Historial) con módulo "otras"', async () => {
    const a = await j(await pedir('/ordenes/api/otras', EDITOR, nueva({ numero: '0910' })));
    const b = await j(await pedir('/ordenes/api/otras', EDITOR, nueva({ numero: '0911', tipo: 'filtrado', datos: { campos: { lote: '26001' }, tablas: {} } })));
    await pedir('/ordenes/api/otras/estado', EDITOR, { id: b.id, estado: 'ejecutada', version: 1 });
    const l = await j(await pedir('/ordenes/api/lista', LECTOR));
    const o = l.ordenes.filter((x: any) => x.modulo === 'otras');
    expect(o.map((x: any) => [x.numero, x.tipo, x.estado]).sort()).toEqual([['0910', 'fraccionamiento', 'pendiente'], ['0911', 'filtrado', 'ejecutada']]);
    expect(o.find((x: any) => x.id === a.id).lotes).toEqual(['26116', '26117']);
    expect(o.find((x: any) => x.id === b.id).lotes).toEqual(['26001']);
  });
  it('las pendientes entran a la Guía de trabajos', async () => {
    const a = await j(await pedir('/ordenes/api/otras', EDITOR, nueva({ numero: '0912' })));
    const g = await j(await pedir('/ordenes/api/guia', EDITOR));
    expect(g.ordenes.some((x: any) => x.modulo === 'otras' && x.id === a.id)).toBe(true);
  });
});
