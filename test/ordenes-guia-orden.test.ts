import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import worker from '../src/index';

const BASE = 'https://catenainstitute.example';
const EDITOR = 'editor-orden@catenawines.com';
const OTRO = 'otro-orden@catenawines.com';
const LECTOR = 'lector-orden@catenawines.com';

async function pedir(ruta: string, email: string, body?: unknown) {
  const headers: Record<string, string> = { 'Cf-Access-Authenticated-User-Email': email };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(BASE + ruta, {
    method: body === undefined ? 'GET' : 'POST', headers, redirect: 'manual',
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}
const ids = (g: any) => g.renglones.map((r: any) => r.id);
const guia = (...id: string[]) => ({ emitio: '', recibio: '', hechas: [], renglones: id.map((x) => ({ id: x, tipo: 'tarea', texto: x })) });

beforeAll(async () => {
  const p = (e: string, r: string) => env.DB.prepare('INSERT OR REPLACE INTO perfiles (email, modulo, rol, nombre) VALUES (?, ?, ?, ?)').bind(e, 'lotes', r, 'X').run();
  await p(EDITOR, 'editor'); await p(OTRO, 'editor'); await p(LECTOR, 'lector');
});
beforeEach(async () => { await env.DB.prepare('DELETE FROM guia_trabajos').run(); });

describe('el orden de la Guía lo ven todos', () => {
  it('lo que reordena un editor lo lee otro usuario, en el mismo orden', async () => {
    expect((await pedir('/ordenes/api/guia', EDITOR, { version: 0, guia: guia('a', 'b', 'c') })).status).toBe(200);
    expect((await pedir('/ordenes/api/guia', EDITOR, { version: 1, guia: guia('c', 'a', 'b') })).status).toBe(200);
    for (const quien of [OTRO, LECTOR]) {
      const g = await (await pedir('/ordenes/api/guia', quien)).json() as any;
      expect(ids(g.guia)).toEqual(['c', 'a', 'b']);
      expect(g.version).toBe(2);
    }
  });
  it('dos personas reordenan sobre la misma versión: la segunda recibe 409 con el orden vigente (no se pisa en silencio)', async () => {
    await pedir('/ordenes/api/guia', EDITOR, { version: 0, guia: guia('a', 'b', 'c') });
    expect((await pedir('/ordenes/api/guia', EDITOR, { version: 1, guia: guia('b', 'a', 'c') })).status).toBe(200);
    const r = await pedir('/ordenes/api/guia', OTRO, { version: 1, guia: guia('c', 'b', 'a') });
    expect(r.status).toBe(409);
    const j = await r.json() as any;
    expect(j.version).toBe(2);
    expect(ids(j.guia)).toEqual(['b', 'a', 'c']);
  });
  it('un lector no puede reordenar', async () => {
    await pedir('/ordenes/api/guia', EDITOR, { version: 0, guia: guia('a', 'b') });
    expect((await pedir('/ordenes/api/guia', LECTOR, { version: 1, guia: guia('b', 'a') })).status).toBe(403);
    expect(ids((await (await pedir('/ordenes/api/guia', LECTOR)).json() as any).guia)).toEqual(['a', 'b']);
  });
});
