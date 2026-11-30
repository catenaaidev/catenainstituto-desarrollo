/**
 * Escondite para casos excepcionales: un ADMIN puede devolver una OT ejecutada
 * a pendiente con un motivo (`reversion`). Editor, o sin motivo: no.
 */
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { validarOrdenesEjecutadas, reversionesAplicadas } from '../src/lotes/motores/proteccion-ot';
import { rutasLotes } from '../src/lotes/rutas';

const doc = (x: Record<string, unknown> = {}) => ({ lotes: [], ...x });
const ot = (x = {}) => ({ id: 'ot-r1', ot: '0970', plantilla: 'traslado', fecha: '2026-11-03', estado: 'ejecutado',
  lotes: [{ lote: '26100', mov_id: 'm1' }], ...x });
const REV = { motivo: 'Se confirmó en la OT equivocada', autor: 'Ana', fecha: '2026-11-05' };
const pend = (x = {}) => ot({ estado: 'pendiente', reversion: REV, ...x });
const ADMIN = { esAdmin: true };

describe('validarOrdenesEjecutadas: reversión', () => {
  it('admin con motivo: ejecutada -> pendiente se acepta', () => {
    expect(validarOrdenesEjecutadas(doc({ ordenes_trabajo: [pend()] }), doc({ ordenes_trabajo: [ot()] }), ADMIN)).toEqual([]);
  });
  it('no admin: se rechaza', () => {
    const e = validarOrdenesEjecutadas(doc({ ordenes_trabajo: [pend()] }), doc({ ordenes_trabajo: [ot()] }), { esAdmin: false });
    expect(e[0]).toContain('no se puede modificar');
    expect(validarOrdenesEjecutadas(doc({ ordenes_trabajo: [pend()] }), doc({ ordenes_trabajo: [ot()] }))[0]).toContain('no se puede modificar');
  });
  it('sin motivo o con motivo corto: se rechaza', () => {
    for (const reversion of [undefined, { ...REV, motivo: '' }, { ...REV, motivo: ' ab ' }]) {
      const e = validarOrdenesEjecutadas(doc({ ordenes_trabajo: [pend({ reversion })] }), doc({ ordenes_trabajo: [ot()] }), ADMIN);
      expect(e.length).toBe(1);
    }
  });
  it('la reversión no permite cambiar nada más (lotes, fecha, número de otras)', () => {
    for (const cambio of [{ lotes: [] }, { fecha: '2026-12-01' }, { plantilla: 'otro' }]) {
      const e = validarOrdenesEjecutadas(doc({ ordenes_trabajo: [pend(cambio)] }), doc({ ordenes_trabajo: [ot()] }), ADMIN);
      expect(e.length, JSON.stringify(cambio)).toBe(1);
    }
  });
  it('no se puede reusar una reversión vieja y el admin tampoco borra', () => {
    const vieja = ot({ reversion: REV });
    expect(validarOrdenesEjecutadas(doc({ ordenes_trabajo: [pend()] }), doc({ ordenes_trabajo: [vieja] }), ADMIN).length).toBe(1);
    expect(validarOrdenesEjecutadas(doc({ ordenes_trabajo: [] }), doc({ ordenes_trabajo: [ot()] }), ADMIN)[0]).toContain('no se puede eliminar');
  });
  it('sigue valiendo para hojas y órdenes de corrección', () => {
    const h = { id: 'oh', tipo: 'agregados', ot: 'B1', estado: 'ejecutada', fecha: '2026-11-03', lotes: [{ lote: '1' }], ejecutada_por: 'x', ejecutada_el: '2026-11-04' };
    const hp = { ...h, estado: 'pendiente', ejecutada_por: '', ejecutada_el: '', reversion: REV };
    expect(validarOrdenesEjecutadas(doc({ ordenes_hojas: [hp] }), doc({ ordenes_hojas: [h] }), ADMIN)).toEqual([]);
    expect(validarOrdenesEjecutadas(doc({ ordenes_hojas: [hp] }), doc({ ordenes_hojas: [h] }))[0]).toContain('no se puede modificar');
  });
  it('reversionesAplicadas lista orden y motivo', () => {
    expect(reversionesAplicadas(doc({ ordenes_trabajo: [pend()] }), doc({ ordenes_trabajo: [ot()] })))
      .toEqual([{ orden: '0970', motivo: REV.motivo }]);
    expect(reversionesAplicadas(doc({ ordenes_trabajo: [ot()] }), doc({ ordenes_trabajo: [ot()] }))).toEqual([]);
  });
});

const ADM = 'admin-rev@catenawines.com';
const EDI = 'editor-rev@catenawines.com';
beforeAll(async () => {
  for (const [email, rol] of [[ADM, 'admin'], [EDI, 'editor']]) {
    await env.DB.prepare(`INSERT OR REPLACE INTO perfiles (email, modulo, rol, nombre) VALUES (?, 'lotes', ?, ?)`).bind(email, rol, rol).run();
  }
});
async function api(email: string, metodo: 'GET' | 'POST', cuerpo?: unknown, ruta = '/datos') {
  const req = new Request('https://catenainstitute.example/lotes/api' + ruta, {
    method: metodo, headers: { 'Content-Type': 'application/json', 'Cf-Access-Authenticated-User-Email': email },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const ctx = createExecutionContext();
  const res = await rutasLotes(req, env, ctx, ruta);
  await waitOnExecutionContext(ctx);
  return res!;
}

describe('POST /lotes/api/datos: reversión de OT ejecutada', () => {
  it('editor 400; admin sin motivo 400; admin con motivo 200 y queda en el historial', async () => {
    type D = Record<string, unknown> & { meta: { version: number } };
    const base = await (await api(ADM, 'GET')).json<D>();
    const con = (version: number, ots: unknown[]) => ({ ...base, meta: { ...base.meta, version }, ordenes_trabajo: ots });
    expect((await api(ADM, 'POST', con(base.meta.version, [ot()]))).status).toBe(200);
    const v1 = (await (await api(ADM, 'GET')).json<D>()).meta.version;

    expect((await api(EDI, 'POST', con(v1, [pend()]))).status).toBe(400);
    expect((await api(ADM, 'POST', con(v1, [pend({ reversion: { ...REV, motivo: '' } })]))).status).toBe(400);
    expect((await api(ADM, 'POST', con(v1, [pend()]))).status).toBe(200);

    const guardado = await (await api(ADM, 'GET')).json<{ ordenes_trabajo: { estado: string; reversion: Record<string, string> }[] }>();
    const o = guardado.ordenes_trabajo.find((x) => (x as unknown as { id: string }).id === 'ot-r1')!;
    expect(o.estado).toBe('pendiente');
    expect(o.reversion.email).toBe(ADM);
    const h = await env.DB.prepare(`SELECT resumen FROM historial WHERE modulo='lotes' ORDER BY version DESC LIMIT 1`).first<{ resumen: string }>();
    expect(h!.resumen).toContain('[REVERSIÓN] 0970');
  });
});
