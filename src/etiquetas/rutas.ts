/**
 * API de etiquetas térmicas: /api/etiquetas/*
 *
 * Permisos [SUPUESTO]: se usa el rol del módulo 'barriles' (las etiquetas son
 * de barricas/vasijas y no hay módulo propio).
 *   lector: ve plantillas y trabajos.
 *   editor/admin: crea, edita y borra plantillas, imprime, confirma, cancela.
 *   admin: además configura las impresoras de etiquetas.
 *
 * Cola propia (etiquetas_trabajos) en vez de impresion_trabajos: ese flujo
 * asume OT HTML->PDF y un CHECK de protocolo; mezclar DPL obligaba a tocar
 * src/vendimia/flujo.ts. El agente local consulta ambas colas con el mismo
 * secreto IMPRESION_TOKEN (/api/etiquetas/agente/*).
 */
import { identidad, puedeEscribir, puedeLeer } from '../auth';
import { json } from '../respuestas';
import { normalizarPlantilla, camposUsados, type Plantilla } from './plantilla';
import { generarDpl } from './dpl';

type Fila = Record<string, any>;
const MAX_COPIAS = 500;
const UUID = '[0-9a-f-]{36}';
const ahora = () => new Date().toISOString();

async function cuerpo(req: Request): Promise<Fila | null> {
  try {
    const b = await req.json();
    return b && typeof b === 'object' && !Array.isArray(b) ? (b as Fila) : null;
  } catch { return null; }
}
const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const invalido = (...detalles: string[]) => json(400, { error: 'datos_invalidos', detalles });

function resumen(f: Fila) {
  return { id: f.id, nombre: f.nombre, ancho: f.ancho_mm, alto: f.alto_mm, version: f.version, autor: f.autor, actualizado: f.actualizado };
}
function completa(f: Fila) {
  return { ...resumen(f), plantilla: JSON.parse(f.json) as Plantilla };
}

async function agente(req: Request, env: Env, sub: string): Promise<Response> {
  const token = (env as any).IMPRESION_TOKEN as string | undefined;
  if (!token) return json(503, { error: 'Impresión automática sin configurar (falta el secreto IMPRESION_TOKEN).' });
  const dado = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const a = new TextEncoder().encode(dado), b = new TextEncoder().encode(token);
  if (a.length !== b.length || !crypto.subtle.timingSafeEqual(a, b)) return json(401, { error: 'token_invalido' });
  if (req.method !== 'POST') return json(404, { error: 'ruta_no_encontrada' });
  if (sub === '/tomar') {
    const t = await env.DB.prepare(
      `SELECT t.*, i.ip, i.puerto FROM etiquetas_trabajos t JOIN etiquetas_impresoras i ON i.id=t.impresora_id AND i.activa=1
       WHERE (t.estado='en_cola' OR (t.estado='tomado' AND t.tomado_hasta<?) OR (t.estado='error' AND t.intentos<3)) ORDER BY t.creado LIMIT 1`,
    ).bind(ahora()).first<Fila>();
    if (!t) return json(200, { trabajo: null });
    const u = await env.DB.prepare("UPDATE etiquetas_trabajos SET estado='tomado', tomado_hasta=?, intentos=intentos+1, actualizado=datetime('now') WHERE id=? AND estado=?")
      .bind(new Date(Date.now() + 120000).toISOString(), t.id, t.estado).run();
    if (u.meta.changes !== 1) return json(200, { trabajo: null });
    // Trabajo RAW: el agente manda `dpl` tal cual por el socket, sin PDF. `copias` ya va dentro del DPL (Q).
    return json(200, { trabajo: { id: t.id, formato: 'dpl', dpl: t.dpl, plantilla: t.plantilla_nombre, copias: t.copias, impresora: { ip: t.ip, puerto: t.puerto } } });
  }
  const m = new RegExp(`^/(${UUID})/resultado$`, 'i').exec(sub);
  if (m) {
    const b = (await cuerpo(req)) ?? {};
    const u = await env.DB.prepare("UPDATE etiquetas_trabajos SET estado=?, error=?, actualizado=datetime('now') WHERE id=? AND estado='tomado'")
      .bind(b.ok ? 'enviado' : 'error', txt(b.error, 500), m[1]).run();
    return json(u.meta.changes === 1 ? 200 : 409, { ok: u.meta.changes === 1 });
  }
  return json(404, { error: 'ruta_no_encontrada' });
}

export async function rutasEtiquetas(req: Request, env: Env, ctx: ExecutionContext, sub: string): Promise<Response> {
  if (sub.startsWith('/agente/')) return agente(req, env, sub.slice('/agente'.length));

  const id = await identidad(req, env, ctx, 'barriles');
  if (!id) return json(401, { error: 'sin_sesion', detalles: ['Tu sesión se cerró. Iniciá sesión de nuevo.'] });
  if (!puedeLeer(id)) return json(403, { error: 'sin_permiso' });
  const escribe = puedeEscribir(id), admin = id.rol === 'admin';
  const sinEscritura = () => json(403, { error: 'sin_permiso', detalles: ['Tu rol es de solo lectura.'] });
  const metodo = req.method;

  try {
    if (sub === '/yo' && metodo === 'GET') return json(200, { email: id.email, rol: id.rol, escribe, admin });

    // ---- plantillas ----
    if (sub === '/plantillas' && metodo === 'GET') {
      const { results } = await env.DB.prepare('SELECT id,nombre,ancho_mm,alto_mm,version,autor,actualizado,json FROM etiquetas_plantillas ORDER BY nombre').all<Fila>();
      return json(200, { plantillas: results.map((f) => ({ ...resumen(f), campos: camposUsados(JSON.parse(f.json)) })) });
    }
    if (sub === '/plantillas' && metodo === 'POST') {
      if (!escribe) return sinEscritura();
      const b = await cuerpo(req);
      const nombre = txt(b?.nombre, 80);
      if (!b || !nombre) return invalido('Falta el nombre de la plantilla.');
      const n = normalizarPlantilla(b.plantilla);
      if (!n.ok) return invalido(...n.errores);
      const nuevo = crypto.randomUUID();
      try {
        await env.DB.prepare('INSERT INTO etiquetas_plantillas(id,nombre,ancho_mm,alto_mm,json,autor) VALUES(?,?,?,?,?,?)')
          .bind(nuevo, nombre, n.plantilla.ancho, n.plantilla.alto, JSON.stringify(n.plantilla), id.email).run();
      } catch (e) {
        if (String((e as Error).message).includes('UNIQUE')) return json(409, { error: 'nombre_repetido', detalles: ['Ya hay una plantilla con ese nombre.'] });
        throw e;
      }
      const f = await env.DB.prepare('SELECT * FROM etiquetas_plantillas WHERE id=?').bind(nuevo).first<Fila>();
      return json(201, completa(f!));
    }
    const mp = new RegExp(`^/plantillas/(${UUID})$`, 'i').exec(sub);
    if (mp) {
      const pid = mp[1];
      const actual = await env.DB.prepare('SELECT * FROM etiquetas_plantillas WHERE id=?').bind(pid).first<Fila>();
      if (!actual) return json(404, { error: 'no_existe' });
      if (metodo === 'GET') return json(200, completa(actual));
      if (!escribe) return sinEscritura();
      if (metodo === 'PUT') {
        const b = await cuerpo(req);
        if (!b || !Number.isInteger(b.version)) return invalido('Falta la versión sobre la que editaste.');
        // La versión se chequea antes de validar (igual que los módulos).
        if (b.version !== actual.version) return json(409, { error: 'version_vieja', actual: completa(actual) });
        const nombre = txt(b.nombre, 80) || actual.nombre;
        const n = normalizarPlantilla(b.plantilla);
        if (!n.ok) return invalido(...n.errores);
        let u;
        try {
          u = await env.DB.prepare("UPDATE etiquetas_plantillas SET nombre=?,ancho_mm=?,alto_mm=?,json=?,version=version+1,autor=?,actualizado=datetime('now') WHERE id=? AND version=?")
            .bind(nombre, n.plantilla.ancho, n.plantilla.alto, JSON.stringify(n.plantilla), id.email, pid, b.version).run();
        } catch (e) {
          if (String((e as Error).message).includes('UNIQUE')) return json(409, { error: 'nombre_repetido', detalles: ['Ya hay una plantilla con ese nombre.'] });
          throw e;
        }
        if (u.meta.changes !== 1) {
          const ahoraF = await env.DB.prepare('SELECT * FROM etiquetas_plantillas WHERE id=?').bind(pid).first<Fila>();
          return json(409, { error: 'version_vieja', actual: ahoraF ? completa(ahoraF) : null });
        }
        return json(200, completa((await env.DB.prepare('SELECT * FROM etiquetas_plantillas WHERE id=?').bind(pid).first<Fila>())!));
      }
      if (metodo === 'DELETE') {
        const version = Number(new URL(req.url).searchParams.get('version'));
        if (!Number.isInteger(version)) return invalido('Falta ?version=.');
        if (version !== actual.version) return json(409, { error: 'version_vieja', actual: completa(actual) });
        const u = await env.DB.prepare('DELETE FROM etiquetas_plantillas WHERE id=? AND version=?').bind(pid, version).run();
        return json(u.meta.changes === 1 ? 200 : 409, { ok: u.meta.changes === 1 });
      }
    }

    // ---- impresoras de etiquetas ----
    if (sub === '/impresoras' && metodo === 'GET') {
      const { results } = await env.DB.prepare('SELECT id,nombre,ip,puerto,dpi,activa,actualizado FROM etiquetas_impresoras ORDER BY nombre').all<Fila>();
      return json(200, { impresoras: results });
    }
    if (sub === '/impresoras' && metodo === 'PUT') {
      if (!admin) return json(403, { error: 'sin_permiso', detalles: ['Solo un administrador configura impresoras.'] });
      const b = await cuerpo(req);
      const nombre = txt(b?.nombre, 60), ip = txt(b?.ip, 100);
      const puerto = b?.puerto === undefined ? 9100 : Number(b.puerto), dpi = b?.dpi === undefined ? 203 : Number(b.dpi);
      if (!b || !nombre || !/^[A-Za-z0-9.\-]+$/.test(ip)) return invalido('Nombre e IP (o nombre de host) son obligatorios.');
      if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) return invalido('Puerto inválido.');
      if (![203, 300, 400, 600].includes(dpi)) return invalido('dpi inválido (203, 300, 400 o 600).');
      const iid = typeof b.id === 'string' && new RegExp(`^${UUID}$`, 'i').test(b.id) ? b.id : crypto.randomUUID();
      const activa = b.activa === false || b.activa === 0 ? 0 : 1;
      try {
        await env.DB.prepare(
          `INSERT INTO etiquetas_impresoras(id,nombre,ip,puerto,dpi,activa,autor) VALUES(?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET nombre=excluded.nombre,ip=excluded.ip,puerto=excluded.puerto,dpi=excluded.dpi,activa=excluded.activa,autor=excluded.autor,actualizado=datetime('now')`,
        ).bind(iid, nombre, ip, puerto, dpi, activa, id.email).run();
      } catch (e) {
        if (String((e as Error).message).includes('UNIQUE')) return json(409, { error: 'nombre_repetido' });
        throw e;
      }
      return json(200, { id: iid, nombre, ip, puerto, dpi, activa });
    }

    // ---- DPL (descarga) e impresión ----
    if ((sub === '/dpl' || sub === '/imprimir') && metodo === 'POST') {
      if (!escribe) return sinEscritura();
      const b = await cuerpo(req);
      if (!b) return invalido('JSON inválido.');
      let plantilla: Plantilla, nombrePl = 'sin guardar', plId: string | null = null;
      if (typeof b.plantilla_id === 'string') {
        const f = await env.DB.prepare('SELECT * FROM etiquetas_plantillas WHERE id=?').bind(b.plantilla_id).first<Fila>();
        if (!f) return json(404, { error: 'plantilla_no_existe' });
        plantilla = JSON.parse(f.json); nombrePl = f.nombre; plId = f.id;
      } else {
        const n = normalizarPlantilla(b.plantilla);
        if (!n.ok) return invalido(...n.errores);
        plantilla = n.plantilla;
      }
      const copias = Math.round(Number(b.copias ?? 1));
      if (!Number.isInteger(copias) || copias < 1 || copias > MAX_COPIAS) return invalido(`Copias entre 1 y ${MAX_COPIAS}.`);
      const datos = b.datos && typeof b.datos === 'object' && !Array.isArray(b.datos) ? (b.datos as Fila) : {};
      const r = generarDpl(plantilla, datos, { copias });
      if (r.faltantes.length && b.permitir_faltantes !== true) {
        return json(422, { error: 'faltan_datos', faltantes: r.faltantes, detalles: [`Faltan datos para: ${r.faltantes.join(', ')}.`] });
      }
      if (sub === '/dpl') {
        return new Response(r.dpl, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="etiqueta.dpl"', 'Cache-Control': 'no-store', 'X-Advertencias': encodeURIComponent(r.advertencias.join(' | ')) } });
      }
      const impr = typeof b.impresora_id === 'string'
        ? await env.DB.prepare('SELECT id,activa FROM etiquetas_impresoras WHERE id=?').bind(b.impresora_id).first<Fila>()
        : await env.DB.prepare('SELECT id,activa FROM etiquetas_impresoras WHERE activa=1 ORDER BY nombre LIMIT 1').first<Fila>();
      if (!impr) return json(409, { error: 'sin_impresora', detalles: ['No hay una impresora de etiquetas configurada.'] });
      if (!impr.activa) return json(409, { error: 'impresora_inactiva', detalles: ['La impresora está desactivada.'] });
      const tid = crypto.randomUUID();
      await env.DB.prepare('INSERT INTO etiquetas_trabajos(id,plantilla_id,plantilla_nombre,impresora_id,dpl,copias,datos,autor) VALUES(?,?,?,?,?,?,?,?)')
        .bind(tid, plId, nombrePl, impr.id, r.dpl, copias, JSON.stringify(datos).slice(0, 4000), id.email).run();
      // Estado real: en_cola. Nunca "impreso" hasta que una persona confirme.
      return json(201, { id: tid, estado: 'en_cola', advertencias: r.advertencias });
    }

    // ---- cola ----
    if (sub === '/trabajos' && metodo === 'GET') {
      const { results } = await env.DB.prepare('SELECT id,plantilla_nombre,impresora_id,copias,estado,intentos,error,autor,creado,actualizado FROM etiquetas_trabajos ORDER BY creado DESC LIMIT 100').all<Fila>();
      return json(200, { trabajos: results });
    }
    const mt = new RegExp(`^/trabajos/(${UUID})/(confirmar|cancelar)$`, 'i').exec(sub);
    if (mt && metodo === 'POST') {
      if (!escribe) return sinEscritura();
      const [, tid, accion] = mt;
      const u = accion === 'confirmar'
        ? await env.DB.prepare("UPDATE etiquetas_trabajos SET estado='confirmado', actualizado=datetime('now') WHERE id=? AND estado='enviado'").bind(tid).run()
        : await env.DB.prepare("UPDATE etiquetas_trabajos SET estado='cancelado', actualizado=datetime('now') WHERE id=? AND estado IN ('en_cola','error')").bind(tid).run();
      if (u.meta.changes !== 1) {
        return json(409, { error: 'estado_incompatible', detalles: [accion === 'confirmar' ? 'Solo se confirma un trabajo ya enviado a la impresora.' : 'Solo se cancela un trabajo en cola o con error.'] });
      }
      return json(200, { ok: true });
    }
    return json(404, { error: `no existe ${metodo} /api/etiquetas${sub}` });
  } catch (e) {
    if (e instanceof Error && e.message.includes('no such table')) {
      return json(503, { error: 'base_sin_inicializar', detalles: ['Falta aplicar la migración 0014 (npm run migrar:nube).'] });
    }
    console.error('etiquetas', e);
    return json(503, { error: 'No se pudo completar la operación. No se perdió nada: reintentá.' });
  }
}
