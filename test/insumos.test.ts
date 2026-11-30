import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import worker from '../src/index';

const ADM = 'adm-ins@catenawines.com';
const EDI = 'edi-ins@catenawines.com';
const LEC = 'lec-ins@catenawines.com';
const SIN = 'sin-ins@catenawines.com';

beforeAll(async () => {
  for (const [email, rol] of [[ADM, 'admin'], [EDI, 'editor'], [LEC, 'lector']]) {
    await env.DB.prepare(`INSERT OR REPLACE INTO perfiles (email, modulo, rol, nombre) VALUES (?, 'lotes', ?, ?)`).bind(email, rol, rol).run();
  }
});

async function api(email: string | null, ruta: string, cuerpo?: unknown, metodo?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (email) headers['Cf-Access-Authenticated-User-Email'] = email;
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request('https://ciw.example/insumos/api' + ruta, {
    method: metodo ?? (cuerpo === undefined ? 'GET' : 'POST'), headers, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  }), env, ctx);
  await waitOnExecutionContext(ctx);
  const tipo = res.headers.get('Content-Type') ?? '';
  return { status: res.status, body: tipo.includes('json') ? await res.json<any>() : await res.text(), res };
}
const op = () => crypto.randomUUID();
const alta = async (extra: Record<string, unknown> = {}) =>
  api(EDI, '/catalogo', { nombre: 'Corcho 45mm', categoria: 'Corchos', unidad: 'u', stock_minimo: 100, ...extra });
const mov = (insumo_id: string, tipo: string, cantidad: number, extra: Record<string, unknown> = {}) =>
  api(EDI, '/movimientos', { op: op(), insumo_id, tipo, cantidad, ...extra });
const stock = async (id: string) => (await api(LEC, '/catalogo/' + id)).body.insumo.stock;

describe('catálogo', () => {
  it('alta con códigos, lectura por código y edición', async () => {
    const r = await alta({ codigos_barras: ['7790001000011', ' 7790001000028 '] });
    expect(r.status).toBe(201);
    expect(r.body.insumo).toMatchObject({ nombre: 'Corcho 45mm', categoria: 'Corchos', stock: 0, activo: true });
    expect(r.body.insumo.codigos_barras).toEqual(['7790001000011', '7790001000028']);
    const id = r.body.insumo.id;

    const porCodigo = await api(LEC, '/codigo/7790001000028');
    expect(porCodigo.status).toBe(200);
    expect(porCodigo.body.insumo.id).toBe(id);
    expect((await api(LEC, '/codigo/0000000000000')).status).toBe(404);

    const ed = await api(EDI, '/catalogo/' + id, { stock_minimo: 250, proveedor: 'Amorim' });
    expect(ed.body.insumo).toMatchObject({ stock_minimo: 250, proveedor: 'Amorim', nombre: 'Corcho 45mm' });
    expect((await api(EDI, '/catalogo/' + id, { nombre: '  ' })).status).toBe(400);
    expect((await api(EDI, '/catalogo', { nombre: 'X', stock_minimo: -1 })).status).toBe(400);
    expect((await api(EDI, '/catalogo', { categoria: 'sin nombre' })).status).toBe(400);
  });

  it('código duplicado rechazado (en el alta y al asociar), incluso con otra capitalización', async () => {
    const a = (await alta({ nombre: 'Cápsula A', codigos_barras: ['abc-123'] })).body.insumo;
    const dup = await alta({ nombre: 'Cápsula B', codigos_barras: ['ABC-123'] });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toBe('codigo_duplicado');
    expect(dup.body.insumo.id).toBe(a.id);
    // No quedó a medias: «Cápsula B» no existe.
    const lista = (await api(LEC, '/catalogo')).body.insumos;
    expect(lista.some((i: any) => i.nombre === 'Cápsula B')).toBe(false);

    const b = (await alta({ nombre: 'Cápsula C' })).body.insumo;
    const asoc = await api(EDI, `/catalogo/${b.id}/codigos`, { codigo: 'abc-123' });
    expect(asoc.status).toBe(409);
    const ok = await api(EDI, `/catalogo/${b.id}/codigos`, { codigo: 'XYZ-9' });
    expect(ok.status).toBe(200);
    expect(ok.body.insumo.codigos_barras).toEqual(['XYZ-9']);
    const quitar = await api(EDI, `/catalogo/${b.id}/codigos/quitar`, { codigo: 'XYZ-9' });
    expect(quitar.body.insumo.codigos_barras).toEqual([]);
  });

  it('baja lógica: sale del catálogo activo, conserva historial y no admite movimientos; reactivar', async () => {
    const i = (await alta({ nombre: 'Etiqueta vieja' })).body.insumo;
    await mov(i.id, 'ingreso', 5);
    expect((await api(EDI, `/catalogo/${i.id}/baja`, {})).body.insumo.activo).toBe(false);
    expect((await api(LEC, '/catalogo')).body.insumos.some((x: any) => x.id === i.id)).toBe(false);
    expect((await api(LEC, '/catalogo?inactivos=1')).body.insumos.some((x: any) => x.id === i.id)).toBe(true);
    const m = await mov(i.id, 'ingreso', 1);
    expect(m.status).toBe(409);
    expect(m.body.error).toBe('insumo_inactivo');
    expect((await api(EDI, `/catalogo/${i.id}/reactivar`, {})).body.insumo.activo).toBe(true);
    expect((await mov(i.id, 'egreso', 2)).status).toBe(201);
    expect(await stock(i.id)).toBe(3);
  });
});

describe('movimientos', () => {
  it('ingreso y egreso: el stock es la suma de movimientos', async () => {
    const i = (await alta({ nombre: 'Caja x6' })).body.insumo;
    const r1 = await mov(i.id, 'ingreso', 120, { lote_proveedor: 'L-77', motivo: 'Remito 4455' });
    expect(r1.status).toBe(201);
    expect(r1.body.insumo.stock).toBe(120);
    const r2 = await mov(i.id, 'egreso', 20.5, { ot: '0123' });
    expect(r2.body.insumo.stock).toBe(99.5);
    const hist = (await api(LEC, '/movimientos?insumo=' + i.id)).body.movimientos;
    expect(hist).toHaveLength(2);
    expect(hist.map((h: any) => h.tipo).sort()).toEqual(['egreso', 'ingreso']);
    expect(hist.find((h: any) => h.tipo === 'ingreso')).toMatchObject({ lote_proveedor: 'L-77', autor: EDI, delta: 120 });
    // validaciones
    expect((await mov(i.id, 'ingreso', 0)).status).toBe(400);
    expect((await mov(i.id, 'ingreso', -3)).status).toBe(400);
    expect((await mov(i.id, 'robo', 3)).status).toBe(400);
    expect((await mov('no-existe', 'ingreso', 3)).status).toBe(404);
    expect((await api(EDI, '/movimientos', { insumo_id: i.id, tipo: 'ingreso', cantidad: 1 })).status).toBe(400); // sin op
  });

  it('egreso mayor al stock: se RECHAZA (409) y no cambia nada', async () => {
    const i = (await alta({ nombre: 'Etiqueta frontal' })).body.insumo;
    await mov(i.id, 'ingreso', 10);
    const r = await mov(i.id, 'egreso', 11);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ error: 'stock_insuficiente', stock: 10 });
    expect(await stock(i.id)).toBe(10);
    expect((await mov(i.id, 'egreso', 10)).status).toBe(201); // justo el stock: se puede
    expect(await stock(i.id)).toBe(0);
  });

  it('op duplicada no duplica el movimiento (doble clic / reintento)', async () => {
    const i = (await alta({ nombre: 'Corcho 49mm' })).body.insumo;
    const o = op();
    const cuerpo = { op: o, insumo_id: i.id, tipo: 'ingreso', cantidad: 50 };
    const a = await api(EDI, '/movimientos', cuerpo);
    const b = await api(EDI, '/movimientos', cuerpo);
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    expect(b.body.repetida).toBe(true);
    expect(await stock(i.id)).toBe(50);
    // En paralelo también: un solo movimiento.
    const o2 = op();
    const par = await Promise.all([1, 2, 3].map(() => api(EDI, '/movimientos', { op: o2, insumo_id: i.id, tipo: 'ingreso', cantidad: 5 })));
    expect(par.every((p) => p.status === 200 || p.status === 201)).toBe(true);
    expect(await stock(i.id)).toBe(55);
    // Un egreso repetido que ya se aplicó tampoco responde "sin stock".
    const o3 = op();
    expect((await api(EDI, '/movimientos', { op: o3, insumo_id: i.id, tipo: 'egreso', cantidad: 55 })).status).toBe(201);
    const rep = await api(EDI, '/movimientos', { op: o3, insumo_id: i.id, tipo: 'egreso', cantidad: 55 });
    expect(rep.status).toBe(200);
    expect(rep.body.repetida).toBe(true);
    expect(await stock(i.id)).toBe(0);
  });

  it('ajuste: exige motivo; acepta cantidad con signo o lo contado; no deja negativo', async () => {
    const i = (await alta({ nombre: 'Cápsula estaño' })).body.insumo;
    await mov(i.id, 'ingreso', 40);
    expect((await mov(i.id, 'ajuste', -5)).status).toBe(400); // sin motivo
    const a = await mov(i.id, 'ajuste', -5, { motivo: 'Rotura en pallet' });
    expect(a.status).toBe(201);
    expect(a.body.insumo.stock).toBe(35);
    const c = await mov(i.id, 'ajuste', 0, { contado: 38, motivo: 'Conteo mensual' });
    expect(c.body.insumo.stock).toBe(38);
    expect(c.body.movimiento.delta).toBe(3);
    expect((await mov(i.id, 'ajuste', 0, { contado: 38, motivo: 'igual' })).status).toBe(400); // sin diferencia
    expect((await mov(i.id, 'ajuste', -100, { motivo: 'error de tipeo' })).status).toBe(409);
    expect(await stock(i.id)).toBe(38);
  });
});

describe('faltantes', () => {
  it('lista los activos con stock <= mínimo, y exporta CSV', async () => {
    const poco = (await alta({ nombre: '=Falta cmd', categoria: 'Cajas', stock_minimo: 10 })).body.insumo;
    const justo = (await alta({ nombre: 'Justo', categoria: 'Cajas', stock_minimo: 10 })).body.insumo;
    const sobra = (await alta({ nombre: 'Sobra', categoria: 'Cajas', stock_minimo: 10 })).body.insumo;
    const baja = (await alta({ nombre: 'Baja', categoria: 'Cajas', stock_minimo: 10 })).body.insumo;
    await mov(poco.id, 'ingreso', 3);
    await mov(justo.id, 'ingreso', 10);
    await mov(sobra.id, 'ingreso', 11);
    await api(EDI, `/catalogo/${baja.id}/baja`, {});

    const r = await api(LEC, '/faltantes');
    expect(r.status).toBe(200);
    const nombres = r.body.faltantes.map((f: any) => f.nombre);
    expect(nombres).toContain('=Falta cmd');
    expect(nombres).toContain('Justo');
    expect(nombres).not.toContain('Sobra');
    expect(nombres).not.toContain('Baja');
    expect(r.body.total).toBe(r.body.faltantes.length);
    expect(r.body.faltantes.find((f: any) => f.nombre === '=Falta cmd')).toMatchObject({ stock: 3, a_reponer: 7, sin_stock: false });

    const csv = await api(LEC, '/faltantes?formato=csv');
    expect(csv.status).toBe(200);
    expect(csv.res.headers.get('Content-Type')).toContain('text/csv');
    expect(csv.res.headers.get('Content-Disposition')).toContain('attachment');
    expect(csv.body).toContain("'=Falta cmd"); // no queda como fórmula de Excel
    expect(csv.body).toContain('Categoría;Insumo');
  });
});

describe('permisos', () => {
  it('sin sesión 401; sin rol 403; lector lee pero no escribe; editor y admin escriben', async () => {
    expect((await api(null, '/catalogo')).status).toBe(401);
    expect((await api(SIN, '/catalogo')).status).toBe(403);
    expect((await api(SIN, '/faltantes')).status).toBe(403);
    expect((await api(LEC, '/catalogo')).status).toBe(200);
    expect((await api(LEC, '/faltantes')).status).toBe(200);
    expect((await api(LEC, '/yo')).body).toMatchObject({ rol: 'lector', puede_escribir: false });

    const i = (await alta({ nombre: 'Permisos' })).body.insumo;
    for (const [ruta, cuerpo] of [
      ['/catalogo', { nombre: 'x' }],
      [`/catalogo/${i.id}`, { nombre: 'y' }],
      [`/catalogo/${i.id}/baja`, {}],
      [`/catalogo/${i.id}/codigos`, { codigo: 'Q1' }],
      ['/movimientos', { op: op(), insumo_id: i.id, tipo: 'ingreso', cantidad: 1 }],
    ] as const) {
      const r = await api(LEC, ruta, cuerpo);
      expect(r.status, ruta).toBe(403);
      expect(r.body.error).toBe('solo_lectura');
    }
    expect(await stock(i.id)).toBe(0);
    expect((await api(ADM, '/catalogo', { nombre: 'Del admin' })).status).toBe(201);
    expect((await api(SIN, '/movimientos', { op: op(), insumo_id: i.id, tipo: 'ingreso', cantidad: 1 })).status).toBe(403);
  });

  it('origen cruzado rechazado', async () => {
    const ctx = createExecutionContext();
    const res = await worker.fetch(new Request('https://ciw.example/insumos/api/catalogo', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://otro.example', 'Cf-Access-Authenticated-User-Email': EDI },
      body: JSON.stringify({ nombre: 'Intruso' }),
    }), env, ctx);
    await waitOnExecutionContext(ctx);
    expect(res.status).toBe(403);
  });
});
