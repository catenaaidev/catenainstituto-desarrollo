import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import worker from '../src/index';

let cookie = '';
async function pedir(path: string, conCookie = true) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request('https://ciw.example' + path, { headers: conCookie ? { Cookie: cookie } : {} }),
    env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return { status: res.status, body: await res.json<any>() };
}
const haceDias = (d: number) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
const guardarDoc = (modulo: string, doc: unknown) =>
  env.DB.prepare(
    "INSERT INTO documento (modulo, version, json, autor, guardado) VALUES (?, 1, ?, 'test', '') ON CONFLICT(modulo) DO UPDATE SET json = excluded.json",
  ).bind(modulo, JSON.stringify(doc)).run();

beforeAll(async () => {
  const ctx = createExecutionContext();
  const login = await worker.fetch(new Request('https://ciw.example/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: 'admin', password: '1234' }) }), env, ctx);
  cookie = (login.headers.get('Set-Cookie') || '').split(';')[0];
  await worker.fetch(new Request('https://ciw.example/api/auth/cambiar-clave', { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ actual: '1234', nueva: 'prueba-tablero-2026' }) }), env, ctx);
});

// El almacenamiento se revierte entre tests: cada uno que necesita datos los siembra.
async function sembrar() {
    await guardarDoc('prensas', {
      meta: { version: 1 },
      lotes: [{ lote: 26001, litros: 225 }, { lote: 26002, litros: 100 }, { lote: 26003, litros: 0 }],
      analisis: [
        { lote: 26001, fecha: haceDias(45), ph: 4.5, av: 0.2, gluc: 0, malico: 0 }, // NO OK y vencido
        { lote: 26002, fecha: haceDias(25), ph: 3.5, av: 0.2, gluc: 0, malico: 0 }, // OK, próximo a vencer
        { lote: 26003, fecha: haceDias(90), ph: 5, av: 3 },                          // vaciado: se ignora
      ],
      ordenes_hojas: [{ id: 'h1', tipo: 'x', ot: '1', estado: 'pendiente', fecha: '2026-10-01', lotes: [{ lote: '26001' }] }],
      config: { alertas: { ph_max: 4.2 } },
    });
    await guardarDoc('lotes', {
      meta: { version: 1 },
      lotes: [{ lote: '26001', variedad: 'Malbec', litros_actuales: 1000 }],
      analisis: [],
      movimientos: [],
      ordenes_correccion: [{ id: 'oc1', numero: 'C1', estado: 'pendiente', fecha: '2026-10-01', lotes: [{ lote: '26001' }] }],
      config: { criterios_fml: { default: { so2_libre_techo: 30 } } },
    });
    await guardarDoc('barriles', {
      version: 3,
      estado: {
        carteles: [{ id: 'c1', num: '101' }, { id: 'c2', num: '101' }, { id: 'c3', num: '102' }],
        pedidos: [{ id: 'p1', hecho: false }, { id: 'p2', hecho: true }],
      },
    });
    const ahora = Date.now();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO vend_periodos(id,nombre,anio,desde,autor) VALUES ('p1','Vendimia T',2026,'2026-02-01','test')"),
      env.DB.prepare("INSERT INTO vend_ingresos(periodo_id,lote,nombre_lote,variedad,vasija,recepcion,estado,autor,informacion_id) VALUES ('p1','26001','Malbec','Malbec','T1','2026-02-01','en_proceso','test','{}')"),
      env.DB.prepare("INSERT INTO vend_ot(id,numero,periodo_id,vasija,tipo,estado,datos,autor) VALUES ('o1','V26-0001','p1','T1','siembra','emitida','{}','test')"),
      env.DB.prepare("INSERT INTO vend_ot(id,numero,periodo_id,vasija,tipo,estado,datos,programada_para,autor) VALUES ('o2','V26-0002','p1','T1','nutrientes','borrador','{}',?,'test')").bind(new Date(ahora + 3 * 3600000).toISOString()),
      env.DB.prepare("INSERT INTO vend_ot(id,numero,periodo_id,vasija,tipo,estado,datos,programada_para,autor) VALUES ('o3','V26-0003','p1','T1','nutrientes','programada','{}',?,'test')").bind(new Date(ahora + 5 * 3600000).toISOString()),
    ]);
}

const forma = (a: any) => {
  expect(['alto', 'medio', 'info']).toContain(a.nivel);
  expect(typeof a.modulo).toBe('string');
  expect(typeof a.titulo).toBe('string');
  expect(typeof a.detalle).toBe('string');
  expect(typeof a.cantidad).toBe('number');
  expect(a.enlace.startsWith('/')).toBe(true);
};

describe('GET /api/tablero', () => {
  it('sin sesión responde 401', async () => {
    const r = await pedir('/api/tablero', false);
    expect(r.status).toBe(401);
    expect(r.body.error).toBe('sin_sesion');
  });

  it('con documentos vacíos, el techo de SO₂ es 40 por defecto', async () => {
    const r = await pedir('/api/tablero');
    expect(r.status).toBe(200);
    expect(typeof r.body.generado).toBe('string');
    const techo = r.body.configuracion.find((c: any) => c.titulo === 'Techo de SO₂ libre');
    expect(techo).toMatchObject({ modulo: 'lotes', estado: 'valor por defecto', enlace: '/lotes/#config' });
    expect(techo.valor).toContain('40 ppm');
    const prensas = r.body.configuracion.find((c: any) => c.modulo === 'prensas');
    expect(prensas.estado).toBe('por defecto');
  });

  it('con datos sembrados devuelve alertas de cada módulo con la forma correcta', async () => {
    await sembrar();
    const r = await pedir('/api/tablero');
    expect(r.status).toBe(200);
    for (const a of r.body.alertas) forma(a);
    const de = (modulo: string) => r.body.alertas.filter((a: any) => a.modulo === modulo);

    // Prensas: 1 NO OK (alto), 1 vencido (medio), 1 próximo (info); el lote vaciado no cuenta.
    const p = de('prensas');
    expect(p.find((a: any) => a.nivel === 'alto')).toMatchObject({ cantidad: 1, enlace: '/prensas/#dashboard' });
    expect(p.find((a: any) => a.nivel === 'medio')).toMatchObject({ cantidad: 1 });
    expect(p.find((a: any) => a.nivel === 'info')).toMatchObject({ cantidad: 1 });

    // Lotes: el motor del tablero marca el lote sin análisis.
    const l = de('lotes');
    expect(l.length).toBeGreaterThan(0);
    expect(l.every((a: any) => a.enlace === '/lotes/#tablero')).toBe(true);

    // Órdenes pendientes de Prensas y de Lotes.
    const o = de('ordenes');
    expect(o.map((a: any) => a.enlace).sort()).toEqual(['/ordenes/?v=pendientes&modulo=lotes', '/ordenes/?v=pendientes&modulo=prensas']);
    expect(o.every((a: any) => a.cantidad === 1)).toBe(true);

    // Barriles: 2 vasijas con cartel (101 y 102) y 1 pedido sin hacer.
    const b = de('barriles');
    expect(b.find((a: any) => a.nivel === 'medio')).toMatchObject({ cantidad: 2 });
    expect(b.find((a: any) => a.nivel === 'info')).toMatchObject({ cantidad: 1 });

    // Vendimia: 1 bloqueada, 1 emitida sin ejecutar, 1 programada <24 h, 1 lote con Información ID incompleta.
    const v = de('vendimia');
    expect(v.find((a: any) => a.titulo.includes('bloqueada'))).toMatchObject({ nivel: 'alto', cantidad: 1 });
    expect(v.find((a: any) => a.titulo.includes('emitida'))).toMatchObject({ nivel: 'medio', cantidad: 1 });
    expect(v.find((a: any) => a.titulo.includes('programada'))).toMatchObject({ nivel: 'info', cantidad: 1 });
    expect(v.find((a: any) => a.titulo.includes('Información ID'))).toMatchObject({ cantidad: 1 });

    // Configuración: techo guardado, alertas personalizadas, impresoras y agente (sin exponer el token).
    const cfg = r.body.configuracion;
    expect(cfg.find((c: any) => c.titulo === 'Techo de SO₂ libre')).toMatchObject({ estado: 'configurado' });
    expect(cfg.find((c: any) => c.titulo === 'Techo de SO₂ libre').valor).toContain('30 ppm');
    expect(cfg.find((c: any) => c.modulo === 'prensas')).toMatchObject({ estado: 'personalizados' });
    expect(cfg.find((c: any) => c.titulo === 'Impresoras')).toBeTruthy();
    expect(cfg.find((c: any) => c.titulo === 'Agente de impresión')).toBeTruthy();
    const token = (env as any).IMPRESION_TOKEN;
    if (token) expect(JSON.stringify(r.body)).not.toContain(token);
    for (const c of cfg) expect(Object.keys(c)).toEqual(expect.arrayContaining(['modulo', 'titulo', 'estado', 'valor', 'enlace']));
  });

  it('un usuario sin rol en un módulo no recibe ese módulo', async () => {
    await sembrar();
    await env.DB.prepare("DELETE FROM perfiles WHERE email = 'admin' AND modulo IN ('barriles','vendimia','prensas')").run();
    const r = await pedir('/api/tablero');
    expect(r.status).toBe(200);
    const mods = new Set(r.body.alertas.map((a: any) => a.modulo));
    expect(mods.has('barriles')).toBe(false);
    expect(mods.has('vendimia')).toBe(false);
    expect(mods.has('prensas')).toBe(false);
    expect(mods.has('lotes')).toBe(true);
    // Órdenes: solo las de Lotes (no tiene rol en Prensas).
    expect(r.body.alertas.filter((a: any) => a.modulo === 'ordenes').map((a: any) => a.enlace)).toEqual(['/ordenes/?v=pendientes&modulo=lotes']);
    expect(r.body.configuracion.some((c: any) => c.modulo === 'prensas' || c.modulo === 'vendimia')).toBe(false);
  });

  it('un módulo con el documento roto devuelve "No se pudo calcular" y no tumba el tablero', async () => {
    await sembrar();
    await env.DB.prepare("UPDATE documento SET json = '{no es json' WHERE modulo = 'lotes'").run();
    const r = await pedir('/api/tablero');
    expect(r.status).toBe(200);
    const roto = r.body.alertas.filter((a: any) => a.modulo === 'lotes');
    expect(roto.some((a: any) => a.titulo === 'No se pudo calcular' && a.nivel === 'info')).toBe(true);
  });
});
