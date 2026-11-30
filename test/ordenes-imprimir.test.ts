import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import worker from '../src/index';
import { proximaOcurrencia, prepararDocumento, emitirProgramadas } from '../src/ordenes/imprimir';

const BASE = 'https://catenainstitute.example';
const EDITOR = 'editor-imp@catenawines.com';
const LECTOR = 'lector-imp@catenawines.com';
const SIN_ROL = 'barriles-imp@catenawines.com';
const HTML = '<h1>OT 0870</h1><p>Lote 26116</p>';

async function pedir(ruta: string, email?: string, body?: unknown, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { ...extra };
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
const imprimir = (email: string, extra: Record<string, unknown> = {}) =>
  pedir('/ordenes/api/imprimir', email, { origen: 'lotes', id: 'ot-1', numero: '0870', html: HTML, ...extra });

beforeAll(async () => {
  const p = (e: string, m: string, r: string) =>
    env.DB.prepare('INSERT OR REPLACE INTO perfiles (email, modulo, rol, nombre) VALUES (?, ?, ?, ?)').bind(e, m, r, 'X').run();
  await p(EDITOR, 'lotes', 'editor');
  await p(LECTOR, 'prensas', 'lector');
  await p(SIN_ROL, 'barriles', 'admin');
});
beforeEach(async () => {
  await env.DB.prepare('DELETE FROM impresion_trabajos').run();
  await env.DB.prepare('DELETE FROM impresion_programas').run();
  await env.DB.prepare('DELETE FROM impresoras').run();
});

describe('proximaOcurrencia (hora de Argentina, UTC-3)', () => {
  // 2026-11-30 es lunes. 12:00 UTC = 09:00 en Argentina.
  const lunes9 = Date.UTC(2026, 10, 30, 12, 0);
  it('el mismo día si la hora todavía no pasó', () => {
    expect(new Date(proximaOcurrencia([1], '10:00', lunes9)!).toISOString()).toBe('2026-11-30T13:00:00.000Z');
  });
  it('si ya pasó, la semana siguiente (o el próximo día elegido)', () => {
    expect(new Date(proximaOcurrencia([1], '08:00', lunes9)!).toISOString()).toBe('2026-12-07T11:00:00.000Z');
    expect(new Date(proximaOcurrencia([1, 3], '08:00', lunes9)!).toISOString()).toBe('2026-12-02T11:00:00.000Z');
  });
  it('estrictamente posterior a "desde" (una emisión no se repite)', () => {
    const t = Date.UTC(2026, 10, 30, 13, 0);
    expect(proximaOcurrencia([1], '10:00', t)).toBe(Date.UTC(2026, 11, 7, 13, 0));
  });
  it('domingo = 7; madrugada de Argentina que en UTC ya es otro día', () => {
    // domingo 6/12 a las 23:30 de Argentina = lunes 7/12 02:30 UTC
    expect(new Date(proximaOcurrencia([7], '23:30', lunes9)!).toISOString()).toBe('2026-12-07T02:30:00.000Z');
  });
  it('hora o días inválidos: null', () => {
    expect(proximaOcurrencia([], '10:00', lunes9)).toBeNull();
    expect(proximaOcurrencia([1], '25:00', lunes9)).toBeNull();
    expect(proximaOcurrencia([1], 'x', lunes9)).toBeNull();
  });
});

describe('prepararDocumento', () => {
  it('rechaza scripts y recursos externos', () => {
    for (const mal of ['<script>1</script>', '<img src=x><iframe src=a>', '<a href="javascript:1">x</a>', '<link rel=stylesheet href=x>'])
      expect(prepararDocumento(mal, 'OT')).toBeNull();
  });
  it('agrega la política de contenido: fragmento, documento con y sin head', () => {
    expect(prepararDocumento(HTML, 'OT 1')).toMatch(/<head>.*Content-Security-Policy.*<\/head><body><h1>/s);
    expect(prepararDocumento('<!doctype html><html><head><title>x</title></head><body>a</body></html>', 'OT')).toMatch(/<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"/);
    expect(prepararDocumento('<html lang="es"><body>a</body></html>', 'OT')).toMatch(/<html lang="es"><head>.*Content-Security-Policy/s);
  });
});

describe('POST /ordenes/api/imprimir', () => {
  it('sin sesión 401, sin rol 403, lector 403', async () => {
    expect((await pedir('/ordenes/api/imprimir', undefined, { origen: 'lotes', id: 'a', html: HTML })).status).toBe(401);
    expect((await imprimir(SIN_ROL)).status).toBe(403);
    expect((await imprimir(LECTOR)).status).toBe(403);
  });
  it('inmediata: queda en_cola con el documento y el ot_id origen:id', async () => {
    const r = await imprimir(EDITOR);
    expect(r.status).toBe(200);
    const { trabajo } = await j(r);
    expect(trabajo.estado).toBe('en_cola');
    const f = await env.DB.prepare('SELECT * FROM impresion_trabajos WHERE id = ?').bind(trabajo.id).first<any>();
    expect(f.ot_id).toBe('lotes:ot-1');
    expect(f.numero).toBe('0870');
    expect(f.documento).toContain('Lote 26116');
    expect(f.documento).toContain('Content-Security-Policy');
    expect(f.estado).toBe('en_cola');
  });
  it('usa la impresora automática activa si hay', async () => {
    await env.DB.prepare("INSERT INTO impresoras (id, nombre, ip, protocolo, puerto, automatico, activa, autor) VALUES ('i1', 'Bodega', '10.0.0.5', 'raw9100', 9100, 1, 1, 'x')").run();
    const { trabajo } = await j(await imprimir(EDITOR));
    expect((await env.DB.prepare('SELECT impresora_id FROM impresion_trabajos WHERE id = ?').bind(trabajo.id).first<any>()).impresora_id).toBe('i1');
  });
  it('valida origen, id, documento, scripts y fechas', async () => {
    expect((await imprimir(EDITOR, { origen: 'x' })).status).toBe(400);
    expect((await imprimir(EDITOR, { id: '' })).status).toBe(400);
    expect((await imprimir(EDITOR, { html: '' })).status).toBe(400);
    expect((await imprimir(EDITOR, { html: '<script>alert(1)</script>' })).status).toBe(400);
    expect((await imprimir(EDITOR, { programada_para: 'ayer' })).status).toBe(400);
    expect((await imprimir(EDITOR, { programada_para: '2020-01-01T10:00:00Z' })).status).toBe(400);
    expect((await imprimir(EDITOR, { dias: [] , hora: '08:00' })).status).toBe(400);
    expect((await imprimir(EDITOR, { dias: [8], hora: '08:00' })).status).toBe(400);
    expect((await imprimir(EDITOR, { dias: [1], hora: '8am' })).status).toBe(400);
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM impresion_trabajos').first<any>()).n).toBe(0);
  });
});

describe('programada: el agente solo ve trabajos vencidos', () => {
  const TOKEN = 'token-de-prueba';
  const tomar = async () => {
    const ctx = createExecutionContext();
    const r = await worker.fetch(new Request(BASE + '/api/impresion/agente/tomar', { method: 'POST', headers: { Authorization: 'Bearer ' + TOKEN } }),
      { ...env, IMPRESION_TOKEN: TOKEN } as typeof env, ctx);
    await waitOnExecutionContext(ctx);
    return await j(r);
  };
  beforeEach(async () => {
    await env.DB.prepare("INSERT INTO impresoras (id, nombre, ip, protocolo, puerto, automatico, activa, autor) VALUES ('i1', 'Bodega', '10.0.0.5', 'raw9100', 9100, 1, 1, 'x')").run();
  });

  it('una fecha futura NO va a la cola: queda en impresion_programas', async () => {
    const futuro = new Date(Date.now() + 3 * 3600_000).toISOString();
    const r = await imprimir(EDITOR, { programada_para: futuro });
    expect(r.status).toBe(200);
    expect((await j(r)).programa.tipo).toBe('unica');
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM impresion_trabajos').first<any>()).n).toBe(0);
    expect((await tomar()).trabajo).toBeNull();
    expect(await emitirProgramadas(env)).toBe(0);   // todavía no vence
  });
  it('al vencer, el cron la emite UNA vez y el agente la toma; el estado nunca es "confirmado" solo', async () => {
    const id = crypto.randomUUID();
    const vence = new Date(Date.now() - 60_000).toISOString();
    await env.DB.prepare("INSERT INTO impresion_programas (id, origen, ref_id, numero, documento, tipo, proxima, dias, hora, activo, autor, creado) VALUES (?, 'lotes', 'ot-1', '0870', ?, 'unica', ?, '[]', '', 1, 'x', ?)")
      .bind(id, prepararDocumento(HTML, 'OT'), vence, vence).run();
    expect(await emitirProgramadas(env)).toBe(1);
    expect(await emitirProgramadas(env)).toBe(0);   // idempotente: ya no está activa
    const filas = (await env.DB.prepare('SELECT estado, ot_id FROM impresion_trabajos').all<any>()).results;
    expect(filas).toEqual([{ estado: 'en_cola', ot_id: 'lotes:ot-1' }]);
    const t = (await tomar()).trabajo;
    expect(t.numero).toBe('0870');
    expect((await env.DB.prepare('SELECT estado FROM impresion_trabajos').first<any>()).estado).toBe('tomado');
  });
  it('semanal: emite y reprograma para el próximo día elegido', async () => {
    const id = crypto.randomUUID(), vence = new Date(Date.now() - 60_000).toISOString();
    await env.DB.prepare("INSERT INTO impresion_programas (id, origen, ref_id, numero, documento, tipo, proxima, dias, hora, activo, autor, creado) VALUES (?, 'guia', 'viva', '', ?, 'semanal', ?, '[1,2,3,4,5,6,7]', '07:00', 1, 'x', ?)")
      .bind(id, prepararDocumento(HTML, 'Guía'), vence, vence).run();
    expect(await emitirProgramadas(env)).toBe(1);
    const p = await env.DB.prepare('SELECT * FROM impresion_programas WHERE id = ?').bind(id).first<any>();
    expect(p.activo).toBe(1);
    expect(p.emisiones).toBe(1);
    expect(Date.parse(p.proxima)).toBeGreaterThan(Date.now());
    expect(Date.parse(p.proxima)).toBeLessThanOrEqual(Date.now() + 25 * 3600_000);
    expect(await emitirProgramadas(env)).toBe(0);
  });
  it('semana: se crea con días y hora, y aparece en el GET con su estado', async () => {
    const r = await imprimir(EDITOR, { dias: [5, 1], hora: '07:30' });
    expect(r.status).toBe(200);
    const prog = (await j(r)).programa;
    expect(prog.dias).toEqual([1, 5]);
    const e = await j(await pedir('/ordenes/api/imprimir?origen=lotes&id=ot-1', LECTOR));
    expect(e.programas).toHaveLength(1);
    expect(e.programas[0]).toMatchObject({ tipo: 'semanal', hora: '07:30', dias: [1, 5] });
    expect(e.puedeEditar).toBe(false);
  });
  it('quitar una programación la desactiva', async () => {
    const { programa } = await j(await imprimir(EDITOR, { dias: [2], hora: '09:00' }));
    expect((await pedir('/ordenes/api/imprimir/programa/cancelar', LECTOR, { id: programa.id })).status).toBe(403);
    expect((await pedir('/ordenes/api/imprimir/programa/cancelar', EDITOR, { id: programa.id })).status).toBe(200);
    expect((await j(await pedir('/ordenes/api/imprimir', EDITOR))).programas).toHaveLength(0);
  });
});

describe('estados de la cola: nada dice "impreso" sin confirmación', () => {
  it('confirmar solo desde "enviado"; cancelar solo en cola o con error', async () => {
    const { trabajo } = await j(await imprimir(EDITOR));
    // en_cola: no se puede confirmar todavía
    expect((await pedir('/ordenes/api/imprimir/confirmar', EDITOR, { id: trabajo.id })).status).toBe(409);
    await env.DB.prepare("UPDATE impresion_trabajos SET estado = 'enviado' WHERE id = ?").bind(trabajo.id).run();
    expect((await pedir('/ordenes/api/imprimir/cancelar', EDITOR, { id: trabajo.id })).status).toBe(409);
    expect((await pedir('/ordenes/api/imprimir/confirmar', LECTOR, { id: trabajo.id })).status).toBe(403);
    expect((await pedir('/ordenes/api/imprimir/confirmar', EDITOR, { id: trabajo.id })).status).toBe(200);
    const l = await j(await pedir('/ordenes/api/imprimir?origen=lotes&id=ot-1', LECTOR));
    expect(l.trabajos.map((t: any) => t.estado)).toEqual(['confirmado']);

    const b = (await j(await imprimir(EDITOR))).trabajo;
    expect((await pedir('/ordenes/api/imprimir/cancelar', EDITOR, { id: b.id })).status).toBe(200);
  });
  it('no toca los trabajos de Vendimia (ot_id sin ":")', async () => {
    await env.DB.prepare("INSERT INTO impresion_trabajos (id, clave, ot_id, numero, version, documento, estado, autor) VALUES ('v1', 'k1', 'uuid-de-vendimia', '1', 1, '<p>x</p>', 'enviado', 'x')").run();
    expect((await pedir('/ordenes/api/imprimir/confirmar', EDITOR, { id: 'v1' })).status).toBe(409);
    expect((await j(await pedir('/ordenes/api/imprimir', EDITOR))).trabajos).toHaveLength(0);
  });
});
