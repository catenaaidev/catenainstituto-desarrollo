/**
 * OT "otras" del sistema: fraccionamientos y filtrado (tabla ordenes_otras,
 * migración 0011). No viven en el documento de Lotes ni de Prensas: son filas
 * propias, con su número en la serie principal compartida.
 *
 * El servidor valida la FORMA (campos de texto y tablas de filas de texto,
 * con techos); qué columnas tiene cada tipo es del formulario
 * (public/ordenes/js/otras-def.js). Un test vigila que los ids coincidan.
 */
import { json } from '../respuestas';
import type { ResumenOrden, EstadoOrden } from './resumen';

export const TIPOS_OTRAS = ['fraccionamiento', 'fraccionamiento-ensayos', 'fraccionamiento-muestras', 'filtrado', 'traslado-recepcion'] as const;
export type TipoOtra = (typeof TIPOS_OTRAS)[number];

export interface DatosOtra { campos: Record<string, string>; tablas: Record<string, Record<string, string>[]> }

const MAX_CAMPOS = 40, MAX_TABLAS = 10, MAX_FILAS = 300, MAX_COLS = 20, MAX_TXT = 1000, MAX_CELDA = 300;
const RE_CLAVE = /^[a-z][a-z0-9_]{0,39}$/;
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RE_NUMERO = /^\d{4}$/;

const esObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
function aTexto(v: unknown, max: number): string | null {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? '1' : '';
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v);
  return s.length > max ? null : s;
}

/** Devuelve los datos normalizados o el motivo del rechazo. */
export function validarDatos(d: unknown): { ok: true; datos: DatosOtra } | { ok: false; motivo: string } {
  if (!esObj(d)) return { ok: false, motivo: 'Datos inválidos.' };
  const camposIn = d.campos ?? {}, tablasIn = d.tablas ?? {};
  if (!esObj(camposIn) || !esObj(tablasIn)) return { ok: false, motivo: 'Datos inválidos.' };
  if (Object.keys(camposIn).length > MAX_CAMPOS || Object.keys(tablasIn).length > MAX_TABLAS) return { ok: false, motivo: 'Demasiados campos o tablas.' };
  const campos: Record<string, string> = {};
  for (const [k, v] of Object.entries(camposIn)) {
    const t = aTexto(v, MAX_TXT);
    if (!RE_CLAVE.test(k) || t === null) return { ok: false, motivo: `Campo inválido: ${k.slice(0, 40)}.` };
    campos[k] = t;
  }
  const tablas: Record<string, Record<string, string>[]> = {};
  for (const [k, filas] of Object.entries(tablasIn)) {
    if (!RE_CLAVE.test(k) || !Array.isArray(filas) || filas.length > MAX_FILAS) return { ok: false, motivo: `Tabla inválida: ${k.slice(0, 40)}.` };
    tablas[k] = [];
    for (const f of filas) {
      if (!esObj(f) || Object.keys(f).length > MAX_COLS) return { ok: false, motivo: `Fila inválida en ${k}.` };
      const fila: Record<string, string> = {};
      for (const [c, v] of Object.entries(f)) {
        const t = aTexto(v, MAX_CELDA);
        if (!RE_CLAVE.test(c) || t === null) return { ok: false, motivo: `Celda inválida en ${k}.` };
        fila[c] = t;
      }
      tablas[k].push(fila);
    }
  }
  return { ok: true, datos: { campos, tablas } };
}

/** Recepción documental: no representa un movimiento de stock. */
export function validarRecepcion(datos: DatosOtra, ejecutar = false): string | null {
  const c = datos.campos;
  const tiene = (v: string | undefined) => !!String(v ?? '').trim();
  const positivo = (v: string | undefined) => /^\d+(?:[.,]\d+)?$/.test(String(v ?? '').trim()) && Number.isFinite(Number(String(v).replace(',', '.'))) && Number(String(v).replace(',', '.')) > 0;
  if (!tiene(c.bodega_origen) || !tiene(c.bodega_destino)) return 'Completá las bodegas de origen y destino.';
  if (c.bodega_origen.trim().toLowerCase() === c.bodega_destino.trim().toLowerCase()) return 'Las bodegas deben ser diferentes.';
  const filas = datos.tablas.recepcion || [];
  if (!filas.length) return 'Agregá al menos un lote a recibir.';
  const claves = new Set<string>();
  for (const f of filas){
    if (!tiene(f.lote) || !tiene(f.vasija) || !positivo(f.previstos)) return 'Completá lote, vasija receptora y litros previstos positivos en cada fila.';
    const clave = [f.lote, f.cisterna || '', f.vasija].map(v=>v.trim().toLowerCase()).join('|');
    if (claves.has(clave)) return 'Hay una fila de recepción duplicada.';
    claves.add(clave);
    if ((tiene(f.recibidos) || ejecutar) && !positivo(f.recibidos)) return 'Indicá los litros recibidos positivos en cada fila.';
    if (ejecutar && Number(f.recibidos.replace(',', '.')) !== Number(f.previstos.replace(',', '.')) && !tiene(f.observacion)) return 'Justificá la diferencia entre litros previstos y recibidos.';
  }
  if (ejecutar && !tiene(c.recibio)) return 'Completá quién recibió el vino.';
  return null;
}

interface Fila { id: string; tipo: string; numero: string; fecha: string; estado: EstadoOrden; datos: string; version: number; emitio: string; autor: string; creado: string; actualizado: string }

const salida = (f: Fila) => ({ id: f.id, tipo: f.tipo, numero: f.numero, fecha: f.fecha, estado: f.estado, version: f.version,
  emitio: f.emitio, autor: f.autor, creado: f.creado, actualizado: f.actualizado, datos: JSON.parse(f.datos) as DatosOtra });

const esFaltaTabla = (e: unknown) => e instanceof Error && e.message.includes('no such table');
const esUnico = (e: unknown) => e instanceof Error && /UNIQUE/i.test(e.message);

/** Para las listas de Órdenes. Sin la tabla (falta migrar) devuelve []. */
export async function resumenOtras(env: Env): Promise<ResumenOrden[]> {
  try {
    const { results } = await env.DB.prepare('SELECT id, tipo, numero, fecha, estado, datos, emitio FROM ordenes_otras')
      .all<Pick<Fila, 'id' | 'tipo' | 'numero' | 'fecha' | 'estado' | 'datos' | 'emitio'>>();
    return (results ?? []).map((f) => {
      const lotes = new Set<string>();
      let loteCorte = '';
      try {
        const d = JSON.parse(f.datos) as DatosOtra;
        const lote = String(d.campos?.lote || '').trim();
        if (lote) lotes.add(lote);
        loteCorte = String(d.campos?.lote_corte || '').trim();
        for (const filas of Object.values(d.tablas || {})) for (const fila of filas) { const l = String(fila.lote || '').trim(); if (l) lotes.add(l); }
      } catch { /* datos rotos: sin lotes */ }
      return { modulo: 'otras', id: f.id, fuente: 'ordenes_otras', tipo: f.tipo, numero: f.numero, fecha: f.fecha,
        estado: f.estado, lotes: [...lotes], lote_corte: loteCorte, emitio: f.emitio } satisfies ResumenOrden;
    });
  } catch (e) {
    if (esFaltaTabla(e)) return [];
    throw e;
  }
}

/** Números de la serie principal que usan estas OT. */
export async function numerosOtras(env: Env): Promise<number[]> {
  try {
    const { results } = await env.DB.prepare('SELECT numero FROM ordenes_otras').all<{ numero: string }>();
    return (results ?? []).map((f) => parseInt(f.numero, 10)).filter((n) => Number.isInteger(n));
  } catch (e) {
    if (esFaltaTabla(e)) return [];
    throw e;
  }
}

export interface ContextoOtras {
  sub: string; req: Request; env: Env; email: string;
  puedeEditar: boolean;
  /** Los números ya usados en la serie principal (los dos módulos, impresas y otras). */
  usados: () => Promise<Set<number>>;
}

const SIN_TABLA = { error: 'base_sin_inicializar', detalles: ['Falta crear la tabla de las OT (migración 0011).'] } as const;
const pad = (n: number) => String(n).padStart(4, '0');
const maximo = (s: Set<number>) => { let m = 0; for (const n of s) if (n > m) m = n; return m; };

export async function rutasOtras(c: ContextoOtras): Promise<Response | null> {
  const { sub, req, env } = c;
  if (!sub.startsWith('/otras')) return null;
  try {
    if (sub === '/otras' && req.method === 'GET') {
      const id = new URL(req.url).searchParams.get('id');
      if (!id) return json(400, { error: 'falta_id' });
      const f = await env.DB.prepare('SELECT * FROM ordenes_otras WHERE id = ?').bind(id).first<Fila>();
      return f ? json(200, { ...salida(f), puedeEditar: c.puedeEditar }) : json(404, { error: 'no_encontrada' });
    }
    if (req.method !== 'POST') return null;
    if (!c.puedeEditar) return json(403, { error: 'sin_permiso', detalles: ['Solo un editor puede cambiar estas órdenes.'] });
    let b: Record<string, unknown>;
    try { const x = await req.json(); if (!esObj(x)) throw new Error('no objeto'); b = x; } catch { return json(400, { error: 'otra_invalida', detalles: ['JSON inválido.'] }); }
    const malo = (m: string) => json(400, { error: 'otra_invalida', detalles: [m] });
    const ahora = new Date().toISOString();
    const emitio = typeof b.emitio === 'string' ? b.emitio.trim().slice(0, 120) : '';

    if (sub === '/otras') {
      if (!TIPOS_OTRAS.includes(b.tipo as TipoOtra)) return malo('Tipo de orden desconocido.');
      if (typeof b.fecha !== 'string' || !RE_FECHA.test(b.fecha)) return malo('Fecha inválida.');
      const v = validarDatos(b.datos ?? { campos: {}, tablas: {} });
      if (!v.ok) return malo(v.motivo);
      if (b.tipo === 'traslado-recepcion'){ const error = validarRecepcion(v.datos); if (error) return malo(error); }
      const usados = await c.usados();
      let numero = typeof b.numero === 'string' ? b.numero.trim() : '';
      if (numero) {
        if (!RE_NUMERO.test(numero)) return malo('N° inválido (4 dígitos).');
        if (usados.has(parseInt(numero, 10))) return json(409, { error: 'numero_en_uso', detalles: [`El N° ${numero} ya está usado.`], siguiente: pad(maximo(usados) + 1) });
      } else numero = pad(maximo(usados) + 1);
      const id = crypto.randomUUID();
      try {
        await env.DB.prepare('INSERT INTO ordenes_otras (id, tipo, numero, fecha, estado, datos, version, emitio, autor, creado, actualizado) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)')
          .bind(id, b.tipo, numero, b.fecha, 'pendiente', JSON.stringify(v.datos), emitio, c.email, ahora, ahora).run();
      } catch (e) {
        if (esUnico(e)) return json(409, { error: 'numero_en_uso', detalles: [`El N° ${numero} ya está usado.`] });
        throw e;
      }
      return json(200, { id, numero, version: 1 });
    }

    const id = typeof b.id === 'string' ? b.id : '';
    const f = id ? await env.DB.prepare('SELECT * FROM ordenes_otras WHERE id = ?').bind(id).first<Fila>() : null;
    if (!f) return json(404, { error: 'no_encontrada' });

    if (sub === '/otras/guardar') {
      if (f.estado === 'ejecutada') return json(409, { error: 'orden_cerrada', detalles: ['Una orden ejecutada no se edita.'] });
      if (typeof b.version !== 'number') return malo('Falta la versión.');
      if (typeof b.fecha !== 'string' || !RE_FECHA.test(b.fecha)) return malo('Fecha inválida.');
      const v = validarDatos(b.datos);
      if (!v.ok) return malo(v.motivo);
      if (f.tipo === 'traslado-recepcion'){ const error = validarRecepcion(v.datos); if (error) return malo(error); }
      let numero = f.numero;
      if (typeof b.numero === 'string' && b.numero.trim() && b.numero.trim() !== f.numero) {
        numero = b.numero.trim();
        if (!RE_NUMERO.test(numero)) return malo('N° inválido (4 dígitos).');
        if ((await c.usados()).has(parseInt(numero, 10))) return json(409, { error: 'numero_en_uso', detalles: [`El N° ${numero} ya está usado.`] });
      }
      let r;
      try {
        r = await env.DB.prepare("UPDATE ordenes_otras SET numero = ?, fecha = ?, datos = ?, emitio = ?, autor = ?, version = version + 1, actualizado = ? WHERE id = ? AND version = ? AND estado != 'ejecutada'")
          .bind(numero, b.fecha, JSON.stringify(v.datos), emitio, c.email, ahora, id, b.version).run();
      } catch (e) {
        if (esUnico(e)) return json(409, { error: 'numero_en_uso', detalles: [`El N° ${numero} ya está usado.`] });
        throw e;
      }
      if ((r.meta?.changes ?? 0) > 0) return json(200, { version: (b.version as number) + 1, numero });
      const actual = await env.DB.prepare('SELECT * FROM ordenes_otras WHERE id = ?').bind(id).first<Fila>();
      return json(409, { error: 'conflicto', actual: actual ? salida(actual) : null });
    }

    if (sub === '/otras/estado') {
      if (!Number.isInteger(b.version) || (b.version as number) < 1) return malo('Falta la versión de la orden. Actualizá la pantalla.');
      if (b.version !== f.version) return json(409, { error: 'conflicto', detalles: ['La orden cambió. Volvé a abrirla antes de continuar.'] });
      const a = b.estado;
      if (a !== 'ejecutada' && a !== 'anulada' && a !== 'pendiente') return malo('Estado inválido.');
      const permitido = (f.estado === 'pendiente' && (a === 'ejecutada' || a === 'anulada')) || (f.estado === 'anulada' && a === 'pendiente');
      if (!permitido) return json(409, { error: 'estado_no_permitido', detalles: [`No se puede pasar de ${f.estado} a ${a}.`] });
      if (f.tipo === 'traslado-recepcion' && a === 'ejecutada'){ const error = validarRecepcion(JSON.parse(f.datos), true); if (error) return malo(error); }
      const r = await env.DB.prepare('UPDATE ordenes_otras SET estado = ?, version = version + 1, autor = ?, actualizado = ? WHERE id = ? AND estado = ? AND version = ?')
        .bind(a, c.email, ahora, id, f.estado, b.version).run();
      return (r.meta?.changes ?? 0) > 0 ? json(200, { estado: a, version: f.version + 1 }) : json(409, { error: 'conflicto', detalles: ['La orden cambió. Volvé a abrirla antes de continuar.'] });
    }

    if (sub === '/otras/eliminar') {
      if (f.estado === 'ejecutada') return json(409, { error: 'orden_cerrada', detalles: ['Una orden ejecutada no se elimina.'] });
      if (!Number.isInteger(b.version) || (b.version as number) < 1) return malo('Falta la versión de la orden. Actualizá la pantalla.');
      if (b.version !== f.version) return json(409, { error: 'conflicto', detalles: ['La orden cambió. Volvé a abrirla antes de eliminarla.'] });
      const r = await env.DB.prepare("DELETE FROM ordenes_otras WHERE id = ? AND estado != 'ejecutada' AND version = ?").bind(id, b.version).run();
      return (r.meta?.changes ?? 0) > 0 ? json(200, { ok: true })
        : json(409, { error: 'conflicto', detalles: ['La orden cambió. Volvé a abrirla antes de eliminarla.'] });
    }
  } catch (e) {
    if (esFaltaTabla(e)) return json(503, SIN_TABLA);
    throw e;
  }
  return null;
}
