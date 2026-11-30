import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import worker from '../src/index';
import { normalizarNumVasija, numerosDeTanque } from '../src/vasija';

const BASE = 'https://ciw.example';
const SOLO_LOTES = 'vasija-lotes@catenawines.com';
const SOLO_BARRILES = 'vasija-barriles@catenawines.com';
const SIN_ROL = 'vasija-nadie@catenawines.com';

async function pedir(ruta: string, email: string | null) {
  const h: Record<string, string> = {};
  if (email) h['Cf-Access-Authenticated-User-Email'] = email;
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(BASE + ruta, { headers: h, redirect: 'manual' }), env, ctx);
  await waitOnExecutionContext(ctx);
  return { status: res.status, body: await res.json<any>().catch(() => null), texto: '' };
}

const guardar = (modulo: string, datos: unknown) =>
  env.DB.prepare('INSERT OR REPLACE INTO documento (modulo, version, json, autor, guardado) VALUES (?, ?, ?, ?, ?)')
    .bind(modulo, 1, JSON.stringify(datos), 'test', '2026-11-04').run();

beforeAll(async () => {
  const p = (e: string, m: string, r: string) =>
    env.DB.prepare('INSERT OR REPLACE INTO perfiles (email, modulo, rol, nombre) VALUES (?, ?, ?, ?)').bind(e, m, r, 'Ana').run();
  await p(SOLO_LOTES, 'lotes', 'lector');
  await p(SOLO_BARRILES, 'barriles', 'lector');
  await guardar('lotes', {
    meta: { version: 1 },
    vasijas: [
      { num: '170', tipo: 'TANQUE OVOIDE AC.INOX.', cap_real: 2600, activa: true },
      { num: '171', tipo: 'TANQUE OVOIDE AC.INOX.', cap_real: 2600, activa: true },
      { num: '172', tipo: 'TANQUE OVOIDE AC.INOX.', cap_real: 2600, activa: false },
    ],
    lotes: [
      { lote: '26217', variedad: 'Malbec', id_texto: 'Malbec Uco', etapa: 'fa', litros_actuales: 2400, vasija_actual: 'H 170' },
    ],
    analisis: [
      { lote: '26217', fecha_analisis: '2026-09-20', so2_libre: 28, ph: 3.7, av: 0.4 },
      { lote: '26217', fecha_analisis: '2026-10-05', so2_libre: 32, ph: 3.65, av: 0.5 },
    ],
    movimientos: [
      { lote: '26217', tipo: 'trasiego', fecha: '2026-10-01', vasija_destino: 'H 170', ot: '0900', litros: 2400 },
      { lote: '26999', tipo: 'trasiego', fecha: '2026-09-01', vasija_destino: 'T 300' },
    ],
    ordenes_trabajo: [
      { id: 'ot-1', ot: '0945', plantilla: 'trasiego', fecha: '2026-11-03', estado: 'pendiente', lotes: [{ lote: '26217' }] },
      { id: 'ot-2', ot: '0944', plantilla: 'trasiego', fecha: '2026-11-02', estado: 'ejecutada', lotes: [{ lote: '26217' }] },
      { id: 'ot-3', ot: '0946', plantilla: 'trasiego', fecha: '2026-11-03', estado: 'pendiente', lotes: [{ lote: '99999' }], destino: 'H 171' },
    ],
    recorridas: [{ id: 'r1', fecha: '2026-11-01', por: 'x', filas: [{ vasija: '170', obs: 'velo leve' }] }],
  });
  await guardar('barriles', { version: 1, estado: {
    inventario: [
      { num: '5001', estado: 'LLENO', cap: 225, litros: 225, lote: '26217', cosecha: '2026', marca: 'SEGUIN', fecha: '2026-10-10',
        cinta_roja: { motivo: 'Degustación', fecha: '2026-11-02', autor: 'Zoe' } },
      { num: '5002', estado: 'VACIO', cap: 225, litros: 0, lote: '' },
    ],
    escaneos: [{ id: 'e1', tipo: 'llenado', ot: '0900', lote: '26217', fecha: '2026-10-10', codigos: ['5001', '5003'] }],
  } });
});

describe('helpers', () => {
  it('normaliza el número y lee los tanques de un texto', () => {
    expect(normalizarNumVasija('T 201')).toBe('201');
    expect(normalizarNumVasija(' tq201 ')).toBe('201');
    expect(numerosDeTanque('H 170 + Barricas')).toEqual(['170']);
    expect(numerosDeTanque('2 barricas + T 201')).toEqual(['201']);
  });
});

describe('GET /api/vasija', () => {
  it('sin sesión: 401; sin rol: 403; sin num: 400', async () => {
    expect((await pedir('/api/vasija?num=170', null)).status).toBe(401);
    expect((await pedir('/api/vasija?num=170', SIN_ROL)).status).toBe(403);
    expect((await pedir('/api/vasija', SOLO_LOTES)).status).toBe(400);
  });

  it('tanque: estado, lote, litros, variedad, último análisis, OT pendientes y movimientos', async () => {
    const r = await pedir('/api/vasija?num=T170', SOLO_LOTES);
    expect(r.status).toBe(200);
    const b = r.body;
    expect(b).toMatchObject({ tipo: 'tanque', num: '170', estado: 'TRASIEGO (OT 0945)', litros: 2400, lote: '26217', variedad: 'Malbec' });
    expect(b.vasija).toMatchObject({ tipo: 'TANQUE OVOIDE AC.INOX.', cap_real: 2600, en_padron: true });
    expect(b.ultimo_analisis).toMatchObject({ fecha: '2026-10-05', so2_libre: 32, ph: 3.65, av: 0.5 });
    expect(b.ot_pendientes.map((o: any) => o.ot)).toEqual(['0945']);
    expect(b.movimientos.map((m: any) => m.ot)).toEqual(['0900']);
    expect(b.observacion).toBe('velo leve');
    // respuesta mínima: nada de usuarios ni del documento entero
    expect(JSON.stringify(b)).not.toMatch(/catenawines|perfiles|password/);
  });

  it('tanque vacío del padrón con una OT pendiente que lo nombra de destino', async () => {
    const b = (await pedir('/api/vasija?num=171', SOLO_LOTES)).body;
    expect(b).toMatchObject({ tipo: 'tanque', estado: 'TRASIEGO (OT 0946)', litros: 0, lote: '' });
    expect(b.ultimo_analisis).toBeNull();
  });

  it('vasija dada de baja sin vino adentro o inexistente: 404', async () => {
    expect((await pedir('/api/vasija?num=172', SOLO_LOTES)).status).toBe(404);
    expect((await pedir('/api/vasija?num=9999', SOLO_LOTES)).status).toBe(404);
  });

  it('barrica (rol en barriles): estado, lote, litros, cinta roja y escaneos', async () => {
    const r = await pedir('/api/vasija?num=5001', SOLO_BARRILES);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ tipo: 'barrica', num: '5001', estado: 'LLENO', litros: 225, lote: '26217', cosecha: '2026' });
    expect(r.body.cinta_roja).toEqual({ motivo: 'Degustación', fecha: '2026-11-02' });
    expect(r.body.movimientos).toEqual([{ fecha: '2026-10-10', tipo: 'llenado', lote: '26217', ot: '0900' }]);
    // sin rol en Lotes no se filtra su documento: ni variedad ni análisis
    expect(r.body.variedad).toBe('');
    expect(r.body.ultimo_analisis).toBeNull();
  });

  it('un usuario solo de Barriles no ve tanques (no tiene Lotes)', async () => {
    expect((await pedir('/api/vasija?num=170', SOLO_BARRILES)).status).toBe(404);
  });

  it('un usuario solo de Lotes no ve barricas', async () => {
    expect((await pedir('/api/vasija?num=5001&tipo=barrica', SOLO_LOTES)).status).toBe(404);
  });

  it('lista para imprimir QR: tanques activos y barricas, según el rol', async () => {
    const l = (await pedir('/api/vasija?lista=1', SOLO_LOTES)).body;
    expect(l.tanques.map((t: any) => t.num)).toEqual(['170', '171']);
    expect(l.barricas).toEqual([]);
    const b = (await pedir('/api/vasija?lista=1', SOLO_BARRILES)).body;
    expect(b.tanques).toEqual([]);
    expect(b.barricas).toEqual(['5001', '5002']);
  });
});
