import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { rutasEtiquetas } from '../src/etiquetas/rutas';

const ADMIN = 'adm-et@catenawines.com', EDITOR = 'ed-et@catenawines.com', LECTOR = 'le-et@catenawines.com';
const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
const PL = { ancho: 100, alto: 50, elementos: [{ tipo: 'texto', x: 5, y: 5, texto: '{{lote}}', fuente: 2, escala: 2 }] };
const AUT = { Authorization: 'Bearer tok-secreto-de-prueba' };

beforeAll(async () => {
  (env as any).IMPRESION_TOKEN = 'tok-secreto-de-prueba';
  for (const [e, rol] of [[ADMIN, 'admin'], [EDITOR, 'editor'], [LECTOR, 'lector']] as const) {
    await env.DB.prepare("INSERT OR REPLACE INTO perfiles (email, modulo, rol, nombre) VALUES (?, 'barriles', ?, ?)").bind(e, rol, rol).run();
  }
});

async function llamar(quien: string | null, metodo: string, ruta: string, cuerpo?: unknown, extra: Record<string, string> = {}) {
  const h: Record<string, string> = { 'Content-Type': 'application/json', ...extra };
  if (quien) h['Cf-Access-Authenticated-User-Email'] = quien;
  const r = await rutasEtiquetas(new Request('https://x.example/api/etiquetas' + ruta, { method: metodo, headers: h, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) }), env, ctx, ruta.split('?')[0]);
  const t = await r.text();
  let j: any = null;
  try { j = JSON.parse(t); } catch { /* texto */ }
  return { s: r.status, j, t };
}


const crear = async (nombre = 'Plantilla', quien = EDITOR) => (await llamar(quien, 'POST', '/plantillas', { nombre, plantilla: PL })).j;
const conImpresora = async () => (await llamar(ADMIN, 'PUT', '/impresoras', { nombre: 'Datamax', ip: '10.0.0.5' })).j;
const encolar = async (pid: string, extra: Record<string, unknown> = {}) =>
  (await llamar(EDITOR, 'POST', '/imprimir', { plantilla_id: pid, datos: { lote: 'L1' }, ...extra })).j;

describe('plantillas (CAS y permisos)', () => {
  it('sin sesion 401; lector lee pero no escribe', async () => {
    expect((await llamar(null, 'GET', '/plantillas')).s).toBe(401);
    expect((await llamar(LECTOR, 'POST', '/plantillas', { nombre: 'x', plantilla: PL })).s).toBe(403);
    expect((await llamar(LECTOR, 'GET', '/plantillas')).s).toBe(200);
  });
  it('editor crea; nombre repetido 409; plantilla invalida 400', async () => {
    const r = await llamar(EDITOR, 'POST', '/plantillas', { nombre: 'Barrica 100x50', plantilla: PL });
    expect(r.s).toBe(201);
    expect(r.j.version).toBe(1);
    expect((await llamar(EDITOR, 'POST', '/plantillas', { nombre: 'barrica 100X50', plantilla: PL })).s).toBe(409);
    expect((await llamar(EDITOR, 'POST', '/plantillas', { nombre: 'mala', plantilla: { elementos: [{ tipo: 'x' }] } })).s).toBe(400);
  });
  it('version vieja da 409 con el documento actual y no pisa; se chequea antes de validar', async () => {
    const { id } = await crear('P');
    const a = await llamar(EDITOR, 'PUT', '/plantillas/' + id, { version: 1, plantilla: { ...PL, alto: 60 } });
    expect(a.s).toBe(200);
    expect(a.j.version).toBe(2);
    const b = await llamar(ADMIN, 'PUT', '/plantillas/' + id, { version: 1, plantilla: { ...PL, alto: 70 } });
    expect(b.s).toBe(409);
    expect(b.j.actual.version).toBe(2);
    expect(b.j.actual.plantilla.alto).toBe(60);
    expect((await llamar(EDITOR, 'PUT', '/plantillas/' + id, { version: 1, plantilla: { elementos: 'roto' } })).s).toBe(409);
    expect((await llamar(EDITOR, 'DELETE', '/plantillas/' + id + '?version=1')).s).toBe(409);
    expect((await llamar(EDITOR, 'DELETE', '/plantillas/' + id + '?version=2')).s).toBe(200);
  });
});

describe('impresion: cola, agente y confirmacion', () => {
  it('solo admin configura impresora; sin impresora no se encola', async () => {
    const { id } = await crear();
    expect((await llamar(EDITOR, 'POST', '/imprimir', { plantilla_id: id, datos: { lote: 'L1' } })).s).toBe(409);
    expect((await llamar(EDITOR, 'PUT', '/impresoras', { nombre: 'Datamax', ip: '10.0.0.5' })).s).toBe(403);
    const r = await llamar(ADMIN, 'PUT', '/impresoras', { nombre: 'Datamax', ip: '10.0.0.5' });
    expect(r.s).toBe(200);
    expect(r.j.puerto).toBe(9100);
    expect((await llamar(ADMIN, 'PUT', '/impresoras', { nombre: 'Mala', ip: 'a b;c' })).s).toBe(400);
  });
  it('faltan datos 422; descarga .dpl', async () => {
    const { id } = await crear();
    await conImpresora();
    const f = await llamar(EDITOR, 'POST', '/imprimir', { plantilla_id: id, datos: {} });
    expect(f.s).toBe(422);
    expect(f.j.faltantes).toEqual(['lote']);
    const d = await llamar(EDITOR, 'POST', '/dpl', { plantilla_id: id, datos: { lote: 'L7' }, copias: 2 });
    expect(d.s).toBe(200);
    expect(d.t.startsWith('\x02m\r\x02L\r')).toBe(true);
    expect(d.t).toContain('Q0002');
  });
  it('encola en en_cola (nunca impreso) y no se confirma lo no enviado', async () => {
    const { id } = await crear();
    await conImpresora();
    expect((await llamar(LECTOR, 'POST', '/imprimir', { plantilla_id: id, datos: { lote: 'L1' } })).s).toBe(403);
    expect((await llamar(EDITOR, 'POST', '/imprimir', { plantilla_id: id, datos: { lote: 'L1' }, copias: 0 })).s).toBe(400);
    const t = await encolar(id, { copias: 4 });
    expect(t.estado).toBe('en_cola');
    expect((await llamar(EDITOR, 'POST', `/trabajos/${t.id}/confirmar`)).s).toBe(409);
  });
  it('el agente exige token', async () => {
    expect((await llamar(null, 'POST', '/agente/tomar')).s).toBe(401);
    expect((await llamar(null, 'POST', '/agente/tomar', {}, { Authorization: 'Bearer otro' })).s).toBe(401);
  });
  it('el agente toma el DPL RAW, informa y la persona confirma', async () => {
    const { id } = await crear();
    await conImpresora();
    const tid = (await encolar(id, { copias: 4 })).id;
    const t = await llamar(null, 'POST', '/agente/tomar', {}, AUT);
    expect(t.s).toBe(200);
    expect(t.j.trabajo.id).toBe(tid);
    expect(t.j.trabajo.formato).toBe('dpl');
    expect(t.j.trabajo.dpl).toContain('Q0004');
    expect(t.j.trabajo.impresora).toEqual({ ip: '10.0.0.5', puerto: 9100 });
    expect((await llamar(null, 'POST', '/agente/tomar', {}, AUT)).j.trabajo).toBeNull();
    expect((await llamar(null, 'POST', `/agente/${tid}/resultado`, { ok: true }, AUT)).s).toBe(200);
    expect((await llamar(null, 'POST', `/agente/${tid}/resultado`, { ok: true }, AUT)).s).toBe(409);
    const lista = await llamar(EDITOR, 'GET', '/trabajos');
    expect(lista.j.trabajos.find((x: any) => x.id === tid).estado).toBe('enviado');
    expect((await llamar(LECTOR, 'POST', `/trabajos/${tid}/confirmar`)).s).toBe(403);
    expect((await llamar(EDITOR, 'POST', `/trabajos/${tid}/confirmar`)).s).toBe(200);
  });
  it('error del agente queda como error y se puede cancelar', async () => {
    const { id } = await crear();
    await conImpresora();
    const tid = (await encolar(id)).id;
    await llamar(null, 'POST', '/agente/tomar', {}, AUT);
    await llamar(null, 'POST', `/agente/${tid}/resultado`, { ok: false, error: 'timeout' }, AUT);
    const x = (await llamar(EDITOR, 'GET', '/trabajos')).j.trabajos.find((y: any) => y.id === tid);
    expect(x.estado).toBe('error');
    expect(x.error).toBe('timeout');
    expect((await llamar(EDITOR, 'POST', `/trabajos/${tid}/cancelar`)).s).toBe(200);
  });
});
