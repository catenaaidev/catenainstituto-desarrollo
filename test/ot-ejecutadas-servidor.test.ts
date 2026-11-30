/**
 * Una OT ejecutada no se borra ni se modifica (Lotes y Prensas); las
 * pendientes se editan y se eliminan/anulan.
 */
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { validarOrdenesEjecutadas } from '../src/lotes/motores/proteccion-ot';
import { rutasPrensas } from '../src/prensas/rutas';

const doc = (x: Record<string, unknown> = {}) => ({ lotes: [], ...x });
const corr = (x = {}) => ({ id: 'oc-1', numero: 'B240', estado: 'ejecutada', fecha: '2026-11-03', lotes: [{ lote: '26100' }],
  ejecucion: { por: 'ana', fecha: '2026-11-04', hechos: [{ lote: '26100' }] }, ...x });
const hoja = (x = {}) => ({ id: 'oh-1', tipo: 'agregados', ot: 'B241', estado: 'ejecutada', fecha: '2026-11-03', lotes: [{ lote: '26100' }],
  ejecutada_por: 'ana', ejecutada_el: '2026-11-04', ...x });
const ot = (x = {}) => ({ id: 'ot-1', ot: '0940', plantilla: 'traslado', fecha: '2026-11-03', estado: 'ejecutado',
  lotes: [{ lote: '26100', mov_id: 'm1' }], ...x });

describe('validarOrdenesEjecutadas', () => {
  it('rechaza borrar una orden de correccion ejecutada', () => {
    const e = validarOrdenesEjecutadas(doc({ ordenes_correccion: [] }), doc({ ordenes_correccion: [corr()] }));
    expect(e).toEqual(['La orden de corrección B240 ya está ejecutada: no se puede eliminar.']);
  });
  it('rechaza modificar una orden de correccion ejecutada (lotes, estado, fecha, numero, ejecucion)', () => {
    for (const cambio of [{ lotes: [] }, { estado: 'pendiente' }, { fecha: '2026-12-01' }, { numero: 'B999' }, { ejecucion: null }]) {
      const e = validarOrdenesEjecutadas(doc({ ordenes_correccion: [corr(cambio)] }), doc({ ordenes_correccion: [corr()] }));
      expect(e.length, JSON.stringify(cambio)).toBe(1);
      expect(e[0]).toContain('no se puede modificar');
    }
  });
  it('rechaza borrar o cambiar una hoja ejecutada (Lotes o Prensas)', () => {
    expect(validarOrdenesEjecutadas(doc({ ordenes_hojas: [] }), doc({ ordenes_hojas: [hoja()] }))[0]).toContain('no se puede eliminar');
    expect(validarOrdenesEjecutadas(doc({ ordenes_hojas: [hoja({ ot: 'B300' })] }), doc({ ordenes_hojas: [hoja()] }))[0]).toContain('no se puede modificar');
  });
  it('rechaza borrar o cambiar una OT de movimientos ejecutada, pero deja renumerarla', () => {
    expect(validarOrdenesEjecutadas(doc({ ordenes_trabajo: [] }), doc({ ordenes_trabajo: [ot()] }))[0]).toContain('no se puede eliminar');
    expect(validarOrdenesEjecutadas(doc({ ordenes_trabajo: [ot({ lotes: [] })] }), doc({ ordenes_trabajo: [ot()] }))[0]).toContain('no se puede modificar');
    expect(validarOrdenesEjecutadas(doc({ ordenes_trabajo: [ot({ ot: '0955', pdf: { estado: 'carpeta' } })] }), doc({ ordenes_trabajo: [ot()] }))).toEqual([]);
  });
  it('las pendientes se editan, se eliminan y se anulan sin problema', () => {
    const p = { ...corr(), estado: 'pendiente', ejecucion: null };
    expect(validarOrdenesEjecutadas(doc({ ordenes_correccion: [] }), doc({ ordenes_correccion: [p] }))).toEqual([]);
    expect(validarOrdenesEjecutadas(doc({ ordenes_correccion: [{ ...p, estado: 'anulada', lotes: [] }] }), doc({ ordenes_correccion: [p] }))).toEqual([]);
    const hp = hoja({ estado: 'pendiente', ejecutada_por: '', ejecutada_el: '' });
    expect(validarOrdenesEjecutadas(doc({ ordenes_hojas: [{ ...hp, ot: 'B250' }] }), doc({ ordenes_hojas: [hp] }))).toEqual([]);
  });
  it('pasar de pendiente a ejecutada es el flujo normal', () => {
    const p = hoja({ estado: 'pendiente', ejecutada_por: '', ejecutada_el: '' });
    expect(validarOrdenesEjecutadas(doc({ ordenes_hojas: [hoja()] }), doc({ ordenes_hojas: [p] }))).toEqual([]);
  });
  it('una ejecutada intacta, o un documento sin ordenes, no da error', () => {
    expect(validarOrdenesEjecutadas(doc({ ordenes_hojas: [hoja()] }), doc({ ordenes_hojas: [hoja()] }))).toEqual([]);
    expect(validarOrdenesEjecutadas(doc(), doc())).toEqual([]);
  });
});

const EDITOR = 'editor-ot@catenawines.com';
beforeAll(async () => {
  await env.DB.prepare(`INSERT OR REPLACE INTO perfiles (email, modulo, rol, nombre) VALUES (?, 'prensas', 'editor', 'Editor')`).bind(EDITOR).run();
});
async function api(metodo: 'GET' | 'POST', cuerpo?: unknown) {
  const req = new Request('https://catenainstitute.example/prensas/api/datos', {
    method: metodo, headers: { 'Content-Type': 'application/json', 'Cf-Access-Authenticated-User-Email': EDITOR },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const ctx = createExecutionContext();
  const res = await rutasPrensas(req, env, ctx, '/datos');
  await waitOnExecutionContext(ctx);
  return res!;
}

describe('POST /prensas/api/datos con hojas de OT', () => {
  it('rechaza (400, en español) borrar una hoja ejecutada y acepta eliminar la pendiente', async () => {
    const base = await (await api('GET')).json<Record<string, unknown> & { meta: { version: number } }>();
    const conHojas = (version: number, hojas: unknown[]) => ({ ...base, meta: { ...base.meta, version }, ordenes_hojas: hojas });
    const ejec = { id: 'oh-e', tipo: 'prensas-muestras', ot: '0960', estado: 'ejecutada', fecha: '2026-11-03', lotes: [], ejecutada_por: 'x', ejecutada_el: '2026-11-04' };
    const pend = { id: 'oh-p', tipo: 'prensas-muestras', ot: '0961', estado: 'pendiente', fecha: '2026-11-03', lotes: [] };
    expect((await api('POST', conHojas(base.meta.version, [ejec, pend]))).status).toBe(200);
    const v1 = (await (await api('GET')).json<{ meta: { version: number } }>()).meta.version;

    const borrarEjec = await api('POST', conHojas(v1, [pend]));
    expect(borrarEjec.status).toBe(400);
    const cuerpo = await borrarEjec.json<{ detalles: string[] }>();
    expect(cuerpo.detalles.join(' ')).toContain('0960 ya está ejecutada: no se puede eliminar');

    expect((await api('POST', conHojas(v1, [ejec]))).status).toBe(200);
  });
});
