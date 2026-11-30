import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import worker from '../src/index';
import { aplicarCambiosInventario, validarCambios } from '../src/barriles/desde-ot';

const inv = (): Record<string, unknown>[] => [
  { num: '101', estado: 'VACIO', cap: 225, litros: 0, lote: '', cosecha: '', marca: 'SEGUIN', fecha: '2026-01-01', ts: 1 },
  { num: '102', estado: 'LLENO', cap: 225, litros: 225, lote: '26217', cosecha: '2026', marca: 'TARANSAUD', fecha: '2026-02-01', ts: 2 },
  { num: '103', estado: 'LLENO', cap: 225, litros: 225, lote: '26300', cosecha: '2026', fecha: '2026-11-20', ts: 3 },
];
const AHORA = Date.parse('2026-11-30T15:00:00Z');

describe('aplicarCambiosInventario', () => {
  it('llena: estado, lote, litros = capacidad, cosecha del lote, sello', () => {
    const i = inv();
    i.push({ num: '104', estado: 'LLENO', cap: 225, litros: 225, lote: '26999', cosecha: '2026' });
    const r = aplicarCambiosInventario(i, [{ num: '101', estado: 'LLENO', lote: '26999' }], 'ana', AHORA);
    expect(r.aplicadas).toEqual(['101']);
    expect(i[0]).toMatchObject({ estado: 'LLENO', lote: '26999', litros: 225, cosecha: '2026', ts: AHORA, por: 'ana', fecha: '2026-11-30' });
    expect(i[0].marca).toBe('SEGUIN'); // no toca otros campos
    expect(i[0].cap).toBe(225);
  });
  it('vacía: lote y cosecha en blanco, litros 0', () => {
    const i = inv();
    const r = aplicarCambiosInventario(i, [{ num: '102', estado: 'VACIO' }], 'ana', AHORA);
    expect(r.aplicadas).toEqual(['102']);
    expect(i[1]).toMatchObject({ estado: 'VACIO', lote: '', cosecha: '', litros: 0, marca: 'TARANSAUD' });
  });
  it('merma: litros del cambio', () => {
    const i = inv();
    aplicarCambiosInventario(i, [{ num: '102', estado: 'MERMO', lote: '26217', litros: 180 }], 'ana', AHORA);
    expect(i[1]).toMatchObject({ estado: 'MERMO', lote: '26217', litros: 180 });
  });
  it('es idempotente: ya estaba así no cuenta ni vuelve a sellar', () => {
    const i = inv();
    const r = aplicarCambiosInventario(i, [{ num: '102', estado: 'LLENO', lote: '26217' }], 'ana', AHORA);
    expect(r.aplicadas).toEqual([]);
    expect(r.sinCambio).toEqual(['102']);
    expect(i[1].ts).toBe(2);
    const r1 = aplicarCambiosInventario(i, [{ num: '101', estado: 'LLENO', lote: '26217' }], 'ana', AHORA);
    const r2 = aplicarCambiosInventario(i, [{ num: '101', estado: 'LLENO', lote: '26217' }], 'ana', AHORA + 1000);
    expect(r1.aplicadas).toEqual(['101']);
    expect(r2.aplicadas).toEqual([]);
    expect(i[0].ts).toBe(AHORA);
  });
  it('informa las barricas inexistentes y no las crea', () => {
    const i = inv();
    const r = aplicarCambiosInventario(i, [{ num: '999', estado: 'VACIO' }], 'ana', AHORA);
    expect(r.inexistentes).toEqual(['999']);
    expect(i).toHaveLength(3);
  });
  it('un dato más nuevo en la fila no se pisa', () => {
    const i = inv();
    const r = aplicarCambiosInventario(i, [{ num: '103', estado: 'VACIO', fecha: '2026-11-10' }], 'ana', AHORA);
    expect(r.viejas).toEqual(['103']);
    expect(i[2].estado).toBe('LLENO');
  });
});

describe('validarCambios', () => {
  it('rechaza estado raro, LLENO sin lote y litros inválidos; deduplica por barrica', () => {
    expect(validarCambios([{ num: '1', estado: 'X' }]).problemas).toHaveLength(1);
    expect(validarCambios([{ num: '1', estado: 'LLENO' }]).problemas).toHaveLength(1);
    expect(validarCambios([{ num: '1', estado: 'MERMO', lote: 'a', litros: -3 }]).problemas).toHaveLength(1);
    expect(validarCambios('x').problemas).toHaveLength(1);
    const v = validarCambios([{ num: '1', estado: 'VACIO' }, { num: '1', estado: 'LLENO', lote: '26217' }]);
    expect(v.problemas).toEqual([]);
    expect(v.cambios).toEqual([{ num: '1', estado: 'LLENO', lote: '26217', litros: null }]);
  });
});

describe('POST /lotes/api/ot-barricas', () => {
  let cookie = '';
  async function post(body: unknown, headers: Record<string, string> = {}) {
    const ctx = createExecutionContext();
    const res = await worker.fetch(new Request('https://ciw.example/lotes/api/ot-barricas', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json', Origin: 'https://ciw.example', ...headers },
      body: JSON.stringify(body),
    }), env, ctx);
    await waitOnExecutionContext(ctx);
    return { status: res.status, body: await res.json<any>() };
  }
  const sembrar = async (version: number, inventario: unknown[]) => {
    await env.DB.prepare(
      `INSERT INTO documento (modulo, version, json, autor, guardado) VALUES ('barriles', ?, ?, 't', 'x')
       ON CONFLICT(modulo) DO UPDATE SET version = excluded.version, json = excluded.json`,
    ).bind(version, JSON.stringify({ version, estado: { inventario, escaneos: [] } })).run();
  };
  const leerDoc = async () => JSON.parse((await env.DB.prepare("SELECT json FROM documento WHERE modulo='barriles'").first<{ json: string }>())!.json);

  beforeAll(async () => {
    const ctx = createExecutionContext();
    const login = await worker.fetch(new Request('https://ciw.example/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: 'admin', password: '1234' }) }), env, ctx);
    cookie = (login.headers.get('Set-Cookie') || '').split(';')[0];
    await worker.fetch(new Request('https://ciw.example/api/auth/cambiar-clave', { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ actual: '1234', nueva: 'prueba-ot-inv-2026' }) }), env, ctx);
  });

  it('aplica, sube la versión en 1 y deja historial', async () => {
    await sembrar(7, inv());
    const r = await post({ ot_n: '0957', cambios: [{ num: '101', estado: 'LLENO', lote: '26217' }, { num: '102', estado: 'VACIO' }, { num: '777', estado: 'VACIO' }] });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ aplicadas: ['101', '102'], inexistentes: ['777'], version: 8 });
    const d = await leerDoc();
    expect(d.version).toBe(8);
    expect(d.estado.inventario[0]).toMatchObject({ estado: 'LLENO', lote: '26217' });
    expect(d.estado.inventario[1]).toMatchObject({ estado: 'VACIO', lote: '' });
    const h = await env.DB.prepare("SELECT resumen FROM historial WHERE modulo='barriles' AND version = 8").first<{ resumen: string }>();
    expect(h!.resumen).toMatch(/OT 0957: llenado\/vaciado de barricas desde Lotes/);
  });

  it('repetir el mismo pedido no cambia nada (idempotente)', async () => {
    await sembrar(20, inv());
    const c = [{ num: '101', estado: 'LLENO', lote: '26217' }];
    expect((await post({ ot_n: '1', cambios: c })).body.version).toBe(21);
    const r = await post({ ot_n: '1', cambios: c });
    expect(r.body).toMatchObject({ aplicadas: [], sinCambio: ['101'], version: 21 });
  });

  it('cambios inválidos 400; origen ajeno 403; sin cookie rechazado', async () => {
    expect((await post({ ot_n: '1', cambios: [{ num: '1', estado: 'LLENO' }] })).status).toBe(400);
    expect((await post({ cambios: [] })).status).toBe(400);
    expect((await post({ ot_n: '1', cambios: [] }, { Origin: 'https://otro.example' })).status).toBe(403);
    expect([401, 403]).toContain((await post({ ot_n: '1', cambios: [] }, { Cookie: '' })).status);
  });
});
