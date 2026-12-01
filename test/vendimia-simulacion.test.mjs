/** Simulación guiada de Vendimia: corre las MISMAS acciones de public/vendimia/simulacion.js
 *  contra el Worker real. Va en .mjs porque importa un .js de public/ sin tipos. */
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import worker from '../src/index';
import { PASOS, crearLoteSimulado, puedeSimular } from '../public/vendimia/simulacion.js';

let cookie = '';
async function pedir(path, body) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request('https://ciw.example/vendimia/api' + path, { method: body === undefined ? 'GET' : 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json', Origin: 'https://ciw.example' }, body: body === undefined ? undefined : JSON.stringify(body) }), env, ctx);
  await waitOnExecutionContext(ctx);
  return { status: res.status, body: await res.json() };
}
// Misma forma que el api() de la pantalla: tira Error con el mensaje del servidor.
const api = async (path, body) => { const r = await pedir(path, body); if (r.status >= 400) throw new Error(r.body.detalles?.join(' ') || r.body.error || 'Error ' + r.status); return r.body; };

beforeAll(async () => {
  const ctx = createExecutionContext();
  const login = await worker.fetch(new Request('https://ciw.example/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: 'admin', password: '1234' }) }), env, ctx);
  cookie = (login.headers.get('Set-Cookie') || '').split(';')[0];
  await worker.fetch(new Request('https://ciw.example/api/auth/cambiar-clave', { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ actual: '1234', nueva: 'prueba-simulacion-2026' }) }), env, ctx);
});

describe('Simulación guiada', () => {
  it('el admin puede simular; sin permisos no', async () => {
    expect(puedeSimular((await api('/criterios')).permisos)).toBe(true);
    expect(puedeSimular({ tecnico: true, operario: true, admin: false })).toBe(false);
    expect(puedeSimular({ tecnico: false, operario: true, admin: true })).toBe(false);
  });

  it('recorre los pasos reales de punta a punta', async () => {
    const est = await crearLoteSimulado(api);
    let L = (await api('/lote/' + est.pid));
    expect(L.info.demo).toBe(true);
    expect(L.info.id_texto).toBe('SIMULACIÓN');
    expect(L.faltan).toEqual([]);

    const res = {};
    for (const p of PASOS) res[p.id] = await p.accion(api, est);

    L = await api('/lote/' + est.pid);
    const th2 = L.ots.find((o) => o.tipo === 'th2');
    expect(th2.estado).toBe('ejecutada');
    const siembra = L.ots.find((o) => o.tipo === 'siembra');
    expect(siembra.estado).toBe('ejecutada');
    const nut = L.ots.find((o) => o.tipo === 'nutrientes');
    expect(nut.estado).toBe('programada');
    const dif = Date.parse(nut.programada_para) - Date.parse(siembra.ejecucion.fecha_real);
    expect(Math.abs(dif - 24 * 3600000)).toBeLessThan(2000);
    const falta = (Date.parse(nut.programada_para) - Date.now()) / 3600000;
    expect(falta).toBeGreaterThan(23); expect(falta).toBeLessThan(24);

    // fin de FA: 1,64 rechazado (lo dice el paso) y 1,58 aceptado
    expect(res['finfa-rechazo']).toMatch(/no es menor que/);
    expect(L.decisiones.filter((d) => d.tipo === 'fin_fa')).toHaveLength(1);
    expect(L.registros.filter((r) => r.tipo === 'fin_fa').map((r) => JSON.parse(r.datos).az_red).sort()).toEqual([1.58, 1.64]);
    expect(L.vasijas[0].fin_fa.estado).toBe('verde');

    // lote de demostración: ninguna impresión encolada
    expect(L.trabajos).toHaveLength(0);
    const imp = await env.DB.prepare('SELECT COUNT(*) n FROM impresion_trabajos t JOIN vend_ot o ON o.id=t.ot_id WHERE o.periodo_id=?').bind(est.pid).first();
    expect(imp.n).toBe(0);
  });

  it('un paso repetido (reintento) no duplica nada', async () => {
    const est = await crearLoteSimulado(api);
    await PASOS[1].accion(api, est); // análisis inicial
    await PASOS[1].accion(api, est); // reintento con la misma operación
    const L = await api('/lote/' + est.pid);
    expect(L.registros.filter((r) => r.tipo === 'analisis_inicial')).toHaveLength(1);
  });
});
