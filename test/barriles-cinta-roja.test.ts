import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import worker from '../src/index';

const BASE = 'https://ciw.example';
const EDITOR = 'cinta-editor@catenawines.com';
const LECTOR = 'cinta-lector@catenawines.com';
const SIN_ROL = 'cinta-nadie@catenawines.com';

async function post(body: unknown, email: string | null, headers: Record<string, string> = {}) {
  const h: Record<string, string> = { 'Content-Type': 'application/json', ...headers };
  if (email) h['Cf-Access-Authenticated-User-Email'] = email;
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(BASE + '/barriles/api/cinta-roja', {
    method: 'POST', headers: h, body: typeof body === 'string' ? body : JSON.stringify(body),
  }), env, ctx);
  await waitOnExecutionContext(ctx);
  return { status: res.status, body: await res.json<any>() };
}

const inv = () => [
  { num: '101', estado: 'VACIO', cap: 225, litros: 0, lote: '' },
  { num: 102, estado: 'LLENO', cap: 225, litros: 225, lote: '26217', cinta_roja: { motivo: 'Defecto', fecha: '2026-11-01', autor: 'x' } },
];
async function sembrar(version: number, inventario: unknown[] | null = inv()) {
  await env.DB.prepare(
    `INSERT INTO documento (modulo, version, json, autor, guardado) VALUES ('barriles', ?, ?, 't', 'x')
     ON CONFLICT(modulo) DO UPDATE SET version = excluded.version, json = excluded.json`,
  ).bind(version, JSON.stringify({ version, estado: inventario ? { inventario } : {} })).run();
}
const leerDoc = async () => JSON.parse((await env.DB.prepare("SELECT json FROM documento WHERE modulo='barriles'").first<{ json: string }>())!.json);

beforeAll(async () => {
  const p = (e: string, r: string) =>
    env.DB.prepare('INSERT OR REPLACE INTO perfiles (email, modulo, rol, nombre) VALUES (?, ?, ?, ?)').bind(e, 'barriles', r, 'Ana').run();
  await p(EDITOR, 'editor');
  await p(LECTOR, 'lector');
});

describe('POST /barriles/api/cinta-roja', () => {
  it('un editor marca una barrica: motivo, fecha y autor, versión +1, historial', async () => {
    await sembrar(5);
    const r = await post({ num: '101', motivo: 'Degustación' }, EDITOR);
    expect(r.status).toBe(200);
    expect(r.body.version).toBe(6);
    expect(r.body.cinta_roja).toMatchObject({ motivo: 'Degustación', autor: 'Ana' });
    expect(r.body.cinta_roja.fecha).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const d = await leerDoc();
    expect(d.version).toBe(6);
    expect(d.estado.inventario[0].cinta_roja.motivo).toBe('Degustación');
    expect(d.estado.inventario[0].estado).toBe('VACIO'); // no toca el resto de la fila
    expect(d.estado.inventario[1].cinta_roja.motivo).toBe('Defecto'); // ni otras filas
    const h = await env.DB.prepare("SELECT resumen FROM historial WHERE modulo='barriles' AND version = 6").first<{ resumen: string }>();
    expect(h!.resumen).toMatch(/Cinta roja: barrica 101 \(Degustación\)/);
  });

  it('quitar: la saca (num numérico en el inventario también se encuentra)', async () => {
    await sembrar(10);
    const r = await post({ num: '102', quitar: true }, EDITOR);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ cinta_roja: null, version: 11 });
    expect((await leerDoc()).estado.inventario[1].cinta_roja).toBeUndefined();
  });

  it('quitar una que no tenía cinta no escribe', async () => {
    await sembrar(20);
    const r = await post({ num: '101', quitar: true }, EDITOR);
    expect(r.body).toMatchObject({ sinCambio: true, version: 20 });
    expect((await leerDoc()).version).toBe(20);
  });

  it('validación: sin motivo 400, sin num 400, JSON roto 400, barrica inexistente 404', async () => {
    await sembrar(30);
    expect((await post({ num: '101' }, EDITOR)).status).toBe(400);
    expect((await post({ num: '101', motivo: '   ' }, EDITOR)).status).toBe(400);
    expect((await post({ motivo: 'x' }, EDITOR)).status).toBe(400);
    expect((await post('{no es json', EDITOR)).status).toBe(400);
    expect((await post({ num: '999', motivo: 'x' }, EDITOR)).status).toBe(404);
    expect((await leerDoc()).version).toBe(30);
  });

  it('sin inventario: 409', async () => {
    await sembrar(40, null);
    expect((await post({ num: '101', motivo: 'x' }, EDITOR)).status).toBe(409);
  });

  it('permisos: lector 403, sin rol 403, sin sesión rechazado, origen ajeno 403', async () => {
    await sembrar(50);
    expect((await post({ num: '101', motivo: 'x' }, LECTOR)).status).toBe(403);
    expect((await post({ num: '101', motivo: 'x' }, SIN_ROL)).status).toBe(403);
    expect([401, 403]).toContain((await post({ num: '101', motivo: 'x' }, null)).status);
    expect((await post({ num: '101', motivo: 'x' }, EDITOR, { Origin: 'https://otro.example' })).status).toBe(403);
    expect((await leerDoc()).version).toBe(50);
  });

  it('dos marcas seguidas sobre filas distintas se acumulan (cada una relee la versión)', async () => {
    await sembrar(60);
    expect((await post({ num: '101', motivo: 'Degustación' }, EDITOR)).body.version).toBe(61);
    // 102 ya tiene cinta: se pisa con el motivo nuevo
    expect((await post({ num: '102', motivo: 'Degustación' }, EDITOR)).body.version).toBe(62);
    const d = await leerDoc();
    expect(d.estado.inventario.map((f: any) => f.cinta_roja?.motivo)).toEqual(['Degustación', 'Degustación']);
  });
});
