// La vasija de una ejecución es la de la OT: solo un técnico puede asentarla en otra, y queda registrado.
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import worker from '../src/index';

let cookie = '';
const OPERARIO = 'operario-clics@catenawines.com';
async function pedir(path: string, body?: unknown, como: 'admin' | 'operario' = 'admin') {
  const ctx = createExecutionContext();
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Origin: 'https://ciw.example' };
  if (como === 'admin') headers.Cookie = cookie; else headers['Cf-Access-Authenticated-User-Email'] = OPERARIO;
  const res = await worker.fetch(new Request('https://ciw.example/vendimia/api' + path, { method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, ctx);
  await waitOnExecutionContext(ctx);
  return { status: res.status, body: await res.json<any>() };
}
const op = () => crypto.randomUUID();
const hace = (h: number) => new Date(Date.now() - h * 3600000).toISOString();
const aa = String(new Date().getFullYear()).slice(-2);

beforeAll(async () => {
  const ctx = createExecutionContext();
  const login = await worker.fetch(new Request('https://ciw.example/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: 'admin', password: '1234' }) }), env, ctx);
  await waitOnExecutionContext(ctx);
  cookie = (login.headers.get('Set-Cookie') || '').split(';')[0];
  await worker.fetch(new Request('https://ciw.example/api/auth/cambiar-clave', { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ actual: '1234', nueva: 'prueba-clics-1234' }) }), env, createExecutionContext());
  await env.DB.prepare("INSERT OR REPLACE INTO perfiles (email, modulo, rol, nombre) VALUES (?, 'vendimia', 'editor', 'Operario')").bind(OPERARIO).run();
});

describe('Vasija fija en la ejecución de una OT', () => {
  it('el operario no puede asentar en otra vasija; el técnico sí y queda registrado; el padrón llega con el lote', async () => {
    const pid = (await pedir('/precargas', { lote: aa + '601', campos: { variedad: 'Malbec' }, nuevo: true })).body.periodo_id;
    await pedir('/registros', { op: op(), periodo_id: pid, vasija: 'T 61', tipo: 'analisis_inicial', fecha_muestra: hace(6), datos: { kg_recibidos: 500, merma: 10, ph: 3.5 } });
    const mov = async (destino: string) => (await pedir('/tecnico/ot', { op: op(), periodo_id: pid, vasija: 'T 61', tipo: 'movimiento', datos: { origen: 'T 61', destino, cantidad: '100', unidad: 'L', instrucciones: 'Trasegar', responsable: 'Bodega', tipo_mov: 'trasiego' } })).body.id as string;

    const a = await mov('T 62'), b = await mov('T 63');
    const ejec = (vasija: string) => ({ op: op(), completa: true, fecha_real: hace(1), cantidad: 100, unidad: 'L', vasija });

    // operario: pide otra vasija → se ignora, se asienta la de la OT y queda anotado el intento
    expect((await pedir(`/ot/${a}/ejecutar`, ejec('T 99'), 'operario')).status).toBe(200);
    let ej = (await pedir('/ot/' + a)).body.ot.ejecucion;
    expect(ej.vasija).toBe('T 61'); expect(ej.vasija_ignorada).toBe('T 99'); expect(ej.vasija_cambiada).toBeUndefined();

    // misma vasija con otro formato (T61 = T 61): no es un cambio
    expect((await pedir(`/ot/${b}/ejecutar`, ejec('t61'))).status).toBe(200);
    ej = (await pedir('/ot/' + b)).body.ot.ejecucion;
    expect(ej.vasija).toBe('T 61'); expect(ej.vasija_cambiada).toBeUndefined(); expect(ej.vasija_ignorada).toBeUndefined();

    // técnico: puede cambiarla y el cambio queda registrado (de → a)
    const c = await mov('T 64');
    expect((await pedir(`/ot/${c}/ejecutar`, ejec('T 70'))).status).toBe(200);
    ej = (await pedir('/ot/' + c)).body.ot.ejecucion;
    expect(ej.vasija).toBe('T 70'); expect(ej.vasija_cambiada).toEqual({ de: 'T 61', a: 'T 70' });

    // el padrón de vasijas conocidas viaja con el lote (para el selector)
    const lote = (await pedir('/lote/' + pid)).body;
    expect(lote.padron_vasijas).toEqual(expect.arrayContaining(['T 61']));
  });
});
