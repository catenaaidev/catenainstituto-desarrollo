// Orden de molienda: precarga por número de orden; un lote por destino.
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import worker from '../src/index';
import { agruparPorDestino } from '../src/vendimia/molienda';

let cookie = '';
async function pedir(path: string, body?: unknown) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request('https://ciw.example/vendimia/api' + path, { method: body === undefined ? 'GET' : 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json', Origin: 'https://ciw.example' }, body: body === undefined ? undefined : JSON.stringify(body) }), env, ctx);
  await waitOnExecutionContext(ctx);
  return { status: res.status, body: await res.json<any>() };
}
beforeAll(async () => {
  const ctx = createExecutionContext();
  const login = await worker.fetch(new Request('https://ciw.example/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: 'admin', password: '1234' }) }), env, ctx);
  cookie = (login.headers.get('Set-Cookie') || '').split(';')[0];
  await worker.fetch(new Request('https://ciw.example/api/auth/cambiar-clave', { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ actual: '1234', nueva: 'prueba-molienda-2026' }) }), env, ctx);
});

describe('agruparPorDestino', () => {
  it('destino vacío hereda el de arriba; el mismo tacho más abajo es el mismo lote', () => {
    const g = agruparPorDestino([{ destino: 'T 205' }, { destino: '' }, { destino: 'T 206' }, { destino: 't205' }]);
    expect(g.grupos.map(x => [x.destino, x.descargas.length])).toEqual([['T 205', 3], ['T 206', 1]]);
    expect(agruparPorDestino([{ destino: '' }]).error).toMatch(/no tiene destino/);
  });
});

describe('orden de molienda', () => {
  it('se carga, se edita y genera un lote por destino, una sola vez', async () => {
    const descargas = [
      { camion: 'AB123', destino: 'T 205', parcela: 'CS NI I Ct. 1', bins_descobajado: '1 CHASIS', estrujado: 'NO', so2: '5400' },
      { camion: 'CD456', destino: '', parcela: 'CS NI I Ct. 1', bins_descobajado: '1 TINA', estrujado: 'NO' },
      { camion: 'EF789', destino: 'T 207', parcela: 'CS NI I Ct. 2', bins_descobajado: '1 TINA', estrujado: 'SI' },
    ];
    const c = await pedir('/ordenes-molienda', { numero: '0123', campania: 2026, variedad: 'Malbec', vinedo: 'Gualtallary', organico_convencional: 'Convencional', descargas });
    expect(c.status).toBe(201);
    expect((await pedir('/ordenes-molienda', { numero: '0123', campania: 2026, descargas })).status).toBe(409);
    expect((await pedir('/ordenes-molienda/' + c.body.id + '/generar-lotes', { version: 99 })).status).toBe(409);
    const g = await pedir('/ordenes-molienda/' + c.body.id + '/generar-lotes', { version: 1 });
    expect(g.status).toBe(200);
    expect(g.body.lotes.map((l: any) => [l.destino, l.descargas])).toEqual([['T 205', 2], ['T 207', 1]]);
    expect(g.body.lotes[0].lote).toMatch(/^26\d{3}$/);
    expect(g.body.lotes[1].lote).not.toBe(g.body.lotes[0].lote);
    // no se vuelve a generar ni se edita
    expect((await pedir('/ordenes-molienda/' + c.body.id + '/generar-lotes', { version: g.body.version })).status).toBe(409);
    expect((await pedir('/ordenes-molienda/' + c.body.id, { numero: '0123', campania: 2026, version: g.body.version, descargas })).status).toBe(409);
    // el lote queda con su vasija y la orden de molienda
    const ing = await env.DB.prepare('SELECT * FROM vend_ingresos WHERE periodo_id=?').bind(g.body.lotes[0].periodo_id).first<any>();
    expect(ing.vasija).toBe('T 205');
    expect(JSON.parse(ing.informacion_id).orden_molienda.numero).toBe('0123');
    // igual que Confirmar precarga: dado de alta en Lotes con la Información ID de la orden
    expect(JSON.parse(ing.informacion_id).precarga.confirmada).toBe(true);
    const doc = JSON.parse((await env.DB.prepare("SELECT json FROM documento WHERE modulo='lotes'").first<any>()).json);
    expect(doc.lotes.find((l: any) => String(l.lote) === g.body.lotes[0].lote)).toMatchObject({ variedad: 'Malbec', vinedo: 'Gualtallary' });
  });
});

describe('números de lote elegidos por la persona', () => {
  it('respeta AANNN de la campaña, no repite ni pisa lotes existentes, y el vacío toma el próximo libre', async () => {
    const d = (destino: string, lote: string) => ({ camion: 'X', destino, lote });
    expect((await pedir('/ordenes-molienda', { numero: 'L1', campania: 2026, descargas: [d('T 1', '25010')] })).body.error).toMatch(/campaña 2026/);
    expect((await pedir('/ordenes-molienda', { numero: 'L1', campania: 2026, descargas: [d('T 1', '26000')] })).body.error).toMatch(/001/);
    const c = await pedir('/ordenes-molienda', { numero: 'L2', campania: 2026, descargas: [d('T 1', '26740'), d('T 2', ''), d('T 3', '26740')] });
    expect(c.status).toBe(201);
    expect((await pedir('/ordenes-molienda/' + c.body.id + '/generar-lotes', { version: 1 })).body.error).toMatch(/repetido/);
    const c2 = await pedir('/ordenes-molienda', { numero: 'L3', campania: 2026, descargas: [d('T 1', '26740'), d('T 2', '')] });
    const g = await pedir('/ordenes-molienda/' + c2.body.id + '/generar-lotes', { version: 1 });
    expect(g.status).toBe(200);
    expect(g.body.lotes[0].lote).toBe('26740');
    expect(g.body.lotes[1].lote).toMatch(/^26\d{3}$/);
    expect(g.body.lotes[1].lote).not.toBe('26740');
    const c3 = await pedir('/ordenes-molienda', { numero: 'L4', campania: 2026, descargas: [d('T 9', '26740')] });
    expect((await pedir('/ordenes-molienda/' + c3.body.id + '/generar-lotes', { version: 1 })).body.error).toMatch(/ya existe/);
  });
});

describe('la orden guarda el formulario oficial y el lote de cada fila', () => {
  it('formulario y lotes_fila vuelven tal cual; celdas raras se descartan', async () => {
    const c = await pedir('/ordenes-molienda', { numero: 'F1', campania: 2026, variedad: 'Malbec' });
    expect(c.status).toBe(201);
    const u = await pedir('/ordenes-molienda/' + c.body.id, { numero: 'F1', campania: 2026, variedad: 'Malbec', version: 1, tipo: 'flujo-tinto-v1',
      formulario: { B11: 'T 205', C11: 'CS NI', J11: true, 'x<y': 'malo' }, lotes_fila: ['26880'], descargas: [{ destino: 'T 205', lote: '26880', parcela: 'CS NI' }] });
    expect(u.status).toBe(200);
    const o = (await pedir('/ordenes-molienda/' + c.body.id)).body;
    expect(o).toMatchObject({ tipo: 'flujo-tinto-v1', formulario: { B11: 'T 205', C11: 'CS NI', J11: true }, lotes_fila: ['26880'] });
    expect(o.formulario['x<y']).toBeUndefined();
  });
});
