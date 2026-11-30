/**
 * Insumos secos: catálogo editable, movimientos y faltantes.
 *
 * - El stock NO se guarda ni se edita: es la suma de insumos_movimientos.delta.
 *   Una corrección es un movimiento de ajuste con motivo (queda trazado).
 * - Un egreso (o ajuste) que dejaría el stock en negativo se RECHAZA (409
 *   stock_insuficiente). La comprobación va dentro del mismo INSERT, así dos
 *   egresos simultáneos no pueden pasarse del stock.
 * - Cada movimiento trae una `op` (uuid): repetirla devuelve el movimiento ya
 *   guardado en vez de duplicarlo (doble clic, reintento por mala señal).
 * - [SUPUESTO] Sin rol propio: la autorización usa el rol del módulo 'lotes'
 *   (admin/editor escriben, lector lee). `perfiles` tiene un CHECK de módulos
 *   y no se rehace; cuando se habilite 'insumos' en perfiles, cambiar solo
 *   `rolInsumos`.
 */
import { identidad, emailDelUsuario, puedeEscribir, puedeLeer, renovarCookie, type Identidad, type Rol } from '../auth';
import { json } from '../respuestas';

export const MODULO_ROL_INSUMOS = 'lotes' as const;

export type Inyector = (
  contexto: { email: string; nombre: string; rol: string; modulo: string; modulos: Record<string, string>; es_admin?: boolean },
  nombre: string,
  modulo: string,
) => string;

const TIPOS = ['ingreso', 'egreso', 'ajuste'] as const;
const MAX_TEXTO = 200;
const MAX_CODIGO = 64;

/** Rol de la persona para insumos (hoy: su rol en 'lotes'). */
export function rolInsumos(id: Identidad | null): Rol | null {
  return id?.rol ?? null;
}

const redondear = (n: number) => Math.round(n * 1000) / 1000;

/** Código de barras normalizado: sin espacios, en mayúsculas. */
export function normalizarCodigo(v: unknown): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const c = String(v).replace(/\s+/g, '').toUpperCase();
  if (!c || c.length > MAX_CODIGO || /[\u0000-\u001f\u007f]/.test(c)) return null;
  return c;
}

function texto(v: unknown, max = MAX_TEXTO): string | null {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t.length > max ? null : t;
}

function numero(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v.replace(',', '.')) : v;
  return typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e9 ? redondear(n) : null;
}

function fechaValida(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return new Date().toISOString();
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return Number.isFinite(Date.parse(t)) ? t : null;
  return Number.isFinite(Date.parse(t)) && t.length <= 40 ? new Date(t).toISOString() : null;
}

interface FilaInsumo {
  id: string; nombre: string; categoria: string; unidad: string; stock_minimo: number;
  proveedor: string; activo: number; autor: string; creado: string; actualizado: string; stock: number;
}

const SELECT_INSUMO = `SELECT i.*, COALESCE((SELECT SUM(m.delta) FROM insumos_movimientos m WHERE m.insumo_id = i.id), 0) AS stock FROM insumos i`;

function presentar(f: FilaInsumo, codigos: string[]) {
  const stock = redondear(f.stock);
  return {
    id: f.id, nombre: f.nombre, categoria: f.categoria, unidad: f.unidad,
    stock_minimo: f.stock_minimo, proveedor: f.proveedor, activo: f.activo === 1,
    codigos_barras: codigos, stock, faltante: stock <= f.stock_minimo,
  };
}

async function codigosDe(env: Env, ids?: string[]): Promise<Map<string, string[]>> {
  const mapa = new Map<string, string[]>();
  const { results } = ids && ids.length === 1
    ? await env.DB.prepare('SELECT codigo, insumo_id FROM insumos_codigos WHERE insumo_id = ? ORDER BY creado').bind(ids[0]).all<{ codigo: string; insumo_id: string }>()
    : await env.DB.prepare('SELECT codigo, insumo_id FROM insumos_codigos ORDER BY creado').all<{ codigo: string; insumo_id: string }>();
  for (const r of results ?? []) {
    const l = mapa.get(r.insumo_id) ?? [];
    l.push(r.codigo);
    mapa.set(r.insumo_id, l);
  }
  return mapa;
}

async function insumoPorId(env: Env, id: string) {
  const f = await env.DB.prepare(`${SELECT_INSUMO} WHERE i.id = ?`).bind(id).first<FilaInsumo>();
  if (!f) return null;
  return presentar(f, (await codigosDe(env, [id])).get(id) ?? []);
}

async function listarInsumos(env: Env, incluirInactivos: boolean) {
  const { results } = await env.DB.prepare(
    `${SELECT_INSUMO} ${incluirInactivos ? '' : 'WHERE i.activo = 1'} ORDER BY i.categoria COLLATE NOCASE, i.nombre COLLATE NOCASE`,
  ).all<FilaInsumo>();
  const codigos = await codigosDe(env);
  return (results ?? []).map((f) => presentar(f, codigos.get(f.id) ?? []));
}

/** Dueño de un código, o null. */
async function duenioDe(env: Env, codigo: string): Promise<{ id: string; nombre: string } | null> {
  return env.DB.prepare('SELECT i.id, i.nombre FROM insumos_codigos c JOIN insumos i ON i.id = c.insumo_id WHERE c.codigo = ?')
    .bind(codigo).first<{ id: string; nombre: string }>();
}

const esUnica = (e: unknown) => e instanceof Error && /UNIQUE|constraint/i.test(e.message);

function celdaCsv(v: unknown): string {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // evita fórmulas al abrir en Excel
  return /[",\n\r;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export async function faltantes(env: Env) {
  const todos = await listarInsumos(env, false);
  return todos
    .filter((i) => i.faltante)
    .map((i) => ({
      id: i.id, nombre: i.nombre, categoria: i.categoria, unidad: i.unidad,
      stock: i.stock, stock_minimo: i.stock_minimo, a_reponer: redondear(i.stock_minimo - i.stock),
      sin_stock: i.stock <= 0, proveedor: i.proveedor,
    }));
}

export async function rutasInsumosApi(req: Request, env: Env, ctx: ExecutionContext, sub: string): Promise<Response> {
  const id = await identidad(req, env, ctx, MODULO_ROL_INSUMOS);
  if (!puedeLeer(id)) return json(403, { error: 'sin_permiso', detalles: ['No tenés acceso a Insumos. Pedíselo a un administrador.'] });
  const url = new URL(req.url);

  try {
    // ---------- Lecturas ----------
    if (req.method === 'GET') {
      if (sub === '/yo') return json(200, { email: id!.email, nombre: id!.nombre ?? id!.email.split('@')[0], rol: rolInsumos(id), puede_escribir: puedeEscribir(id) });

      if (sub === '/catalogo') {
        return json(200, { insumos: await listarInsumos(env, url.searchParams.get('inactivos') === '1') });
      }

      const ficha = /^\/catalogo\/([\w-]{1,64})$/.exec(sub);
      if (ficha) {
        const i = await insumoPorId(env, ficha[1]);
        return i ? json(200, { insumo: i }) : json(404, { error: 'insumo_no_encontrado' });
      }

      const porCodigo = /^\/codigo\/([^/]+)$/.exec(sub);
      if (porCodigo) {
        let c: string | null;
        try { c = normalizarCodigo(decodeURIComponent(porCodigo[1])); }
        catch { return json(400, { error: 'codigo_invalido' }); }
        if (!c) return json(400, { error: 'codigo_invalido' });
        const d = c ? await duenioDe(env, c) : null;
        const i = d ? await insumoPorId(env, d.id) : null;
        return i ? json(200, { insumo: i }) : json(404, { error: 'codigo_desconocido', codigo: c });
      }

      if (sub === '/faltantes') {
        const lista = await faltantes(env);
        if (url.searchParams.get('formato') === 'csv') {
          const filas = [['Categoría', 'Insumo', 'Unidad', 'Stock', 'Mínimo', 'A reponer', 'Proveedor']]
            .concat(lista.map((f) => [f.categoria, f.nombre, f.unidad, String(f.stock), String(f.stock_minimo), String(f.a_reponer), f.proveedor]));
          const cuerpo = '﻿' + filas.map((f) => f.map(celdaCsv).join(';')).join('\r\n') + '\r\n';
          return new Response(cuerpo, {
            status: 200,
            headers: {
              'Content-Type': 'text/csv; charset=utf-8',
              'Content-Disposition': 'attachment; filename="faltantes-insumos.csv"',
              'Cache-Control': 'no-store',
            },
          });
        }
        return json(200, { total: lista.length, faltantes: lista });
      }

      if (sub === '/movimientos') {
        const insumo = url.searchParams.get('insumo') ?? '';
        const limite = Math.min(Math.max(parseInt(url.searchParams.get('limite') ?? '100', 10) || 100, 1), 500);
        const { results } = await env.DB.prepare(
          `SELECT m.id, m.insumo_id, i.nombre AS insumo, i.unidad, m.tipo, m.cantidad, m.delta, m.lote_proveedor, m.fecha, m.motivo, m.ot, m.autor, m.creado
           FROM insumos_movimientos m JOIN insumos i ON i.id = m.insumo_id
           WHERE (? = '' OR m.insumo_id = ?) ORDER BY m.fecha DESC, m.creado DESC, m.rowid DESC LIMIT ?`,
        ).bind(insumo, insumo, limite).all();
        return json(200, { movimientos: results ?? [] });
      }
      return json(404, { error: 'ruta_no_encontrada' });
    }

    // ---------- Escrituras ----------
    if (req.method !== 'POST') return json(404, { error: 'ruta_no_encontrada' });
    if (!puedeEscribir(id)) return json(403, { error: 'solo_lectura', detalles: ['Tu rol solo permite consultar.'] });
    if (req.headers.get('Origin') && req.headers.get('Origin') !== url.origin) return json(403, { error: 'origen_invalido' });
    if (!req.headers.get('Content-Type')?.includes('application/json')) return json(415, { error: 'formato_invalido' });
    const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b || typeof b !== 'object' || Array.isArray(b)) return json(400, { error: 'datos_invalidos' });
    const email = id!.email;
    const ahora = new Date().toISOString();

    // Alta de insumo
    if (sub === '/catalogo') {
      const nombre = texto(b.nombre);
      const categoria = texto(b.categoria);
      const unidad = texto(b.unidad, 20);
      const proveedor = texto(b.proveedor);
      const minimo = b.stock_minimo === undefined || b.stock_minimo === '' ? 0 : numero(b.stock_minimo);
      if (!nombre) return json(400, { error: 'falta_nombre', detalles: ['Indicá el nombre del insumo.'] });
      if (categoria === null || unidad === null || proveedor === null) return json(400, { error: 'datos_invalidos', detalles: ['Algún texto es demasiado largo.'] });
      if (minimo === null || minimo < 0) return json(400, { error: 'minimo_invalido', detalles: ['El stock mínimo tiene que ser un número mayor o igual a 0.'] });
      const codigos: string[] = [];
      for (const c of Array.isArray(b.codigos_barras) ? b.codigos_barras : []) {
        const n = normalizarCodigo(c);
        if (!n) return json(400, { error: 'codigo_invalido', detalles: ['Un código de barras no es válido.'] });
        if (!codigos.includes(n)) codigos.push(n);
      }
      for (const c of codigos) {
        const d = await duenioDe(env, c);
        if (d) return json(409, { error: 'codigo_duplicado', codigo: c, insumo: d, detalles: [`El código ${c} ya está asociado a «${d.nombre}».`] });
      }
      const nuevo = crypto.randomUUID();
      try {
        await env.DB.batch([
          env.DB.prepare('INSERT INTO insumos (id, nombre, categoria, unidad, stock_minimo, proveedor, activo, autor, creado, actualizado) VALUES (?,?,?,?,?,?,1,?,?,?)')
            .bind(nuevo, nombre, categoria, unidad || 'u', minimo, proveedor, email, ahora, ahora),
          ...codigos.map((c) => env.DB.prepare('INSERT INTO insumos_codigos (codigo, insumo_id, autor, creado) VALUES (?,?,?,?)').bind(c, nuevo, email, ahora)),
        ]);
      } catch (e) {
        if (esUnica(e)) return json(409, { error: 'codigo_duplicado', detalles: ['Alguno de los códigos ya está asociado a otro insumo.'] });
        throw e;
      }
      return json(201, { insumo: await insumoPorId(env, nuevo) });
    }

    // Edición / baja lógica / reactivación
    const edicion = /^\/catalogo\/([\w-]{1,64})(?:\/(baja|reactivar))?$/.exec(sub);
    if (edicion) {
      const actual = await insumoPorId(env, edicion[1]);
      if (!actual) return json(404, { error: 'insumo_no_encontrado' });
      if (edicion[2]) {
        await env.DB.prepare('UPDATE insumos SET activo = ?, actualizado = ? WHERE id = ?')
          .bind(edicion[2] === 'baja' ? 0 : 1, ahora, actual.id).run();
        return json(200, { insumo: await insumoPorId(env, actual.id) });
      }
      const nombre = b.nombre === undefined ? actual.nombre : texto(b.nombre);
      const categoria = b.categoria === undefined ? actual.categoria : texto(b.categoria);
      const unidad = b.unidad === undefined ? actual.unidad : texto(b.unidad, 20);
      const proveedor = b.proveedor === undefined ? actual.proveedor : texto(b.proveedor);
      const minimo = b.stock_minimo === undefined ? actual.stock_minimo : numero(b.stock_minimo);
      if (!nombre) return json(400, { error: 'falta_nombre', detalles: ['Indicá el nombre del insumo.'] });
      if (categoria === null || unidad === null || proveedor === null) return json(400, { error: 'datos_invalidos' });
      if (minimo === null || minimo < 0) return json(400, { error: 'minimo_invalido' });
      await env.DB.prepare('UPDATE insumos SET nombre=?, categoria=?, unidad=?, stock_minimo=?, proveedor=?, actualizado=? WHERE id=?')
        .bind(nombre, categoria, unidad || 'u', minimo, proveedor, ahora, actual.id).run();
      return json(200, { insumo: await insumoPorId(env, actual.id) });
    }

    // Asociar / quitar un código de barras
    const cod = /^\/catalogo\/([\w-]{1,64})\/codigos(\/quitar)?$/.exec(sub);
    if (cod) {
      const actual = await insumoPorId(env, cod[1]);
      if (!actual) return json(404, { error: 'insumo_no_encontrado' });
      const c = normalizarCodigo(b.codigo);
      if (!c) return json(400, { error: 'codigo_invalido', detalles: ['El código de barras no es válido.'] });
      if (cod[2]) {
        await env.DB.prepare('DELETE FROM insumos_codigos WHERE codigo = ? AND insumo_id = ?').bind(c, actual.id).run();
        return json(200, { insumo: await insumoPorId(env, actual.id) });
      }
      const d = await duenioDe(env, c);
      if (d && d.id !== actual.id) return json(409, { error: 'codigo_duplicado', codigo: c, insumo: d, detalles: [`El código ${c} ya está asociado a «${d.nombre}».`] });
      try {
        await env.DB.prepare('INSERT OR IGNORE INTO insumos_codigos (codigo, insumo_id, autor, creado) VALUES (?,?,?,?)').bind(c, actual.id, email, ahora).run();
      } catch (e) {
        if (esUnica(e)) return json(409, { error: 'codigo_duplicado', codigo: c });
        throw e;
      }
      // INSERT OR IGNORE puede perder una carrera contra otro insumo.
      const asignado = await duenioDe(env, c);
      if (!asignado || asignado.id !== actual.id) return json(409, { error: 'codigo_duplicado', codigo: c, insumo: asignado, detalles: ['El código ya fue asociado por otro usuario. Volvé a escanear.'] });
      return json(200, { insumo: await insumoPorId(env, actual.id) });
    }

    // Movimiento: ingreso | egreso | ajuste
    if (sub === '/movimientos') {
      const op = typeof b.op === 'string' && /^[\w-]{8,64}$/.test(b.op) ? b.op : null;
      if (!op) return json(400, { error: 'falta_op', detalles: ['Falta el identificador de la operación.'] });
      const previo = await env.DB.prepare('SELECT id, insumo_id, tipo, cantidad, delta FROM insumos_movimientos WHERE op = ?').bind(op).first<{ insumo_id: string }>();
      if (previo) return json(200, { repetida: true, movimiento: previo, insumo: await insumoPorId(env, previo.insumo_id) });

      const tipo = TIPOS.find((t) => t === b.tipo);
      if (!tipo) return json(400, { error: 'tipo_invalido', detalles: ['El tipo tiene que ser ingreso, egreso o ajuste.'] });
      const insumoId = typeof b.insumo_id === 'string' ? b.insumo_id : '';
      const insumo = await insumoPorId(env, insumoId);
      if (!insumo) return json(404, { error: 'insumo_no_encontrado' });
      if (!insumo.activo) return json(409, { error: 'insumo_inactivo', detalles: ['El insumo está dado de baja. Reactivalo para moverlo.'] });

      const motivo = texto(b.motivo, 500);
      const ot = texto(b.ot, 60);
      const lote = texto(b.lote_proveedor, 100);
      const fecha = fechaValida(b.fecha);
      if (motivo === null || ot === null || lote === null) return json(400, { error: 'datos_invalidos', detalles: ['Algún texto es demasiado largo.'] });
      if (!fecha) return json(400, { error: 'fecha_invalida' });

      let cantidad: number | null;
      let delta: number;
      let stockEsperado: number | null = null;
      if (tipo === 'ajuste') {
        // O bien la cantidad con signo, o bien lo contado (el sistema calcula la diferencia).
        if (b.contado !== undefined && b.contado !== null && b.contado !== '') {
          const contado = numero(b.contado);
          if (contado === null || contado < 0) return json(400, { error: 'cantidad_invalida', detalles: ['Lo contado tiene que ser un número mayor o igual a 0.'] });
          // El conteo absoluto solo vale respecto del stock observado.
          stockEsperado = b.stock_esperado === undefined ? insumo.stock : numero(b.stock_esperado);
          if (stockEsperado === null || stockEsperado < 0) return json(400, { error: 'stock_esperado_invalido' });
          if (stockEsperado !== insumo.stock) return json(409, { error: 'stock_cambio', stock: insumo.stock, detalles: ['El stock cambió desde que abriste el ajuste. Revisá los movimientos y volvé a contar.'] });
          delta = redondear(contado - insumo.stock);
          cantidad = delta;
        } else {
          cantidad = numero(b.cantidad);
          if (cantidad === null) return json(400, { error: 'cantidad_invalida', detalles: ['Indicá la cantidad del ajuste (con signo) o lo contado.'] });
          delta = cantidad;
        }
        if (delta === 0) return json(400, { error: 'ajuste_sin_diferencia', detalles: ['El conteo coincide con el stock: no hay nada que ajustar.'] });
        if (!motivo) return json(400, { error: 'falta_motivo', detalles: ['Un ajuste necesita su motivo.'] });
      } else {
        cantidad = numero(b.cantidad);
        if (cantidad === null || cantidad <= 0) return json(400, { error: 'cantidad_invalida', detalles: ['La cantidad tiene que ser un número mayor que 0.'] });
        delta = tipo === 'ingreso' ? cantidad : -cantidad;
      }

      const mid = crypto.randomUUID();
      let cambios = 0;
      try {
        const r = await env.DB.prepare(
          `INSERT INTO insumos_movimientos (id, op, insumo_id, tipo, cantidad, delta, lote_proveedor, fecha, motivo, ot, autor, creado)
           SELECT ?,?,?,?,?,?,?,?,?,?,?,?
           WHERE COALESCE((SELECT SUM(delta) FROM insumos_movimientos WHERE insumo_id = ?), 0) + ? >= -0.0000001
             AND EXISTS (SELECT 1 FROM insumos WHERE id = ? AND activo = 1 AND unidad = ?)
             AND (? IS NULL OR ROUND(COALESCE((SELECT SUM(delta) FROM insumos_movimientos WHERE insumo_id = ?), 0), 3) = ?)`,
        ).bind(mid, op, insumo.id, tipo, cantidad, delta, lote, fecha, motivo, ot, email, ahora, insumo.id, delta, insumo.id, insumo.unidad, stockEsperado, insumo.id, stockEsperado).run();
        cambios = r.meta.changes ?? 0;
      } catch (e) {
        if (!esUnica(e)) throw e;
      }
      if (!cambios) {
        const ya = await env.DB.prepare('SELECT id, insumo_id, tipo, cantidad, delta FROM insumos_movimientos WHERE op = ?').bind(op).first<{ insumo_id: string }>();
        if (ya) return json(200, { repetida: true, movimiento: ya, insumo: await insumoPorId(env, ya.insumo_id) });
        const vigente = await insumoPorId(env, insumo.id);
        if (!vigente?.activo) return json(409, { error: 'insumo_inactivo', detalles: ['El insumo ya no está activo.'] });
        if (vigente.unidad !== insumo.unidad || (stockEsperado !== null && vigente.stock !== stockEsperado)) return json(409, { error: 'stock_cambio', stock: vigente.stock, detalles: ['El stock o la unidad cambió. Cerrá el ajuste, actualizá el stock y revisá el conteo.'] });
        const hay = vigente.stock;
        return json(409, {
          error: 'stock_insuficiente', stock: hay, pedido: Math.abs(delta),
          detalles: [`No alcanza el stock: hay ${hay} ${insumo.unidad} y se pidieron ${Math.abs(delta)}. Si el conteo real es otro, cargá un ajuste de inventario.`],
        });
      }
      const res = json(201, {
        repetida: false,
        movimiento: { id: mid, insumo_id: insumo.id, tipo, cantidad, delta },
        insumo: await insumoPorId(env, insumo.id),
      });
      return res;
    }

    return json(404, { error: 'ruta_no_encontrada' });
  } catch (e) {
    if (e instanceof Error && e.message.includes('no such table')) {
      return json(503, { error: 'base_sin_inicializar', detalles: ['Falta aplicar la migración 0013_insumos.'] });
    }
    console.error('insumos', e);
    return json(500, { error: 'error_interno' });
  }
}

/**
 * Entrada desde src/index.ts: pantalla (/insumos/) con identidad inyectada, API
 * (/insumos/api/*) y archivos estáticos.
 */
export async function rutasInsumos(req: Request, env: Env, ctx: ExecutionContext, ruta: string, inyectar: Inyector): Promise<Response> {
  if (ruta === '/insumos/api' || ruta.startsWith('/insumos/api/')) {
    if (!(await emailDelUsuario(req, env))) {
      return json(401, { error: 'sin_sesion', detalles: ['Tu sesión se cerró. Iniciá sesión de nuevo.'] });
    }
    return rutasInsumosApi(req, env, ctx, ruta.slice('/insumos/api'.length) || '/');
  }

  if (ruta === '/insumos' || ruta === '/insumos/' || ruta === '/insumos/index.html') return servirPantalla(req, env, inyectar);
  return env.ASSETS.fetch(req);
}

async function servirPantalla(req: Request, env: Env, inyectar: Inyector): Promise<Response> {
  const email = await emailDelUsuario(req, env);
  if (!email) return Response.redirect(new URL('/login.html', req.url).toString(), 302);
  const { results } = await env.DB.prepare('SELECT modulo, rol, nombre FROM perfiles WHERE email = ?')
    .bind(email).all<{ modulo: string; rol: string; nombre: string | null }>();
  const modulos = Object.fromEntries((results ?? []).map((r) => [r.modulo, r.rol]));
  const rol = modulos[MODULO_ROL_INSUMOS];
  if (!rol) return Response.redirect(new URL('/', req.url).toString(), 302);

  const url = new URL(req.url);
  url.pathname = '/insumos/';
  const res = await env.ASSETS.fetch(new Request(url, { method: 'GET', headers: req.headers }));
  if (!res.ok || !(res.headers.get('Content-Type') ?? '').includes('text/html')) return res;

  const nombre = results?.[0]?.nombre ?? email.split('@')[0];
  const contexto = { email, nombre, rol, modulo: 'insumos', modulos };
  const html = (await res.text()).replace('</head>', () => inyectar(contexto, nombre, 'insumos'));
  const headers: Record<string, string> = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };
  const cookie = renovarCookie(req);
  if (cookie) headers['Set-Cookie'] = cookie;
  return new Response(html, { status: 200, headers });
}
