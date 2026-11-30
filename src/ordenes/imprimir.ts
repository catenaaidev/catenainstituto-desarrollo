/**
 * Impresión de cualquier OT desde Órdenes, sobre la cola que ya consume el
 * agente de la bodega (tablas impresoras / impresion_trabajos, migración 0010).
 *
 * - Inmediata: encola un trabajo (estado en_cola).
 * - Programada: queda en impresion_programas (migración 0011), única o
 *   semanal. El cron de cada 5 minutos (emitirProgramadas) copia a la cola las
 *   que vencen: el agente solo ve trabajos vencidos y no hubo que tocar su
 *   consulta.
 *
 * Los estados son los de la cola: en_cola → tomado → enviado → confirmado, o
 * error / cancelado. "enviado" lo informa el agente (entregó a la impresora);
 * "confirmado" lo marca una persona. Nada dice "impreso" sin confirmación.
 */
import { json } from '../respuestas';

export const ORIGENES = ['lotes', 'prensas', 'otras', 'guia'] as const;
const MAX_HTML = 400_000;
/** Argentina no tiene horario de verano: UTC-3 fijo. */
const OFFSET_AR_MS = 3 * 3600_000;

const esObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const esFaltaTabla = (e: unknown) => e instanceof Error && e.message.includes('no such table');

/** Próxima ocurrencia (ms UTC, estrictamente posterior a `desdeMs`) de un día
 * de `dias` (1 = lunes ... 7 = domingo) a la `hora` HH:MM de Argentina. */
export function proximaOcurrencia(dias: number[], hora: string, desdeMs: number): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(hora);
  if (!m || !dias.length) return null;
  const hh = Number(m[1]), mm = Number(m[2]);
  if (hh > 23 || mm > 59) return null;
  const local = new Date(desdeMs - OFFSET_AR_MS);
  for (let d = 0; d <= 7; d++) {
    const dia = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + d));
    const iso = ((dia.getUTCDay() + 6) % 7) + 1;
    if (!dias.includes(iso)) continue;
    const utc = Date.UTC(dia.getUTCFullYear(), dia.getUTCMonth(), dia.getUTCDate(), hh, mm) + OFFSET_AR_MS;
    if (utc > desdeMs) return utc;
  }
  return null;
}

/** Documento que recibe el agente: el HTML de la pantalla con una política que
 * le prohíbe cargar o ejecutar nada de afuera (lo abre un navegador sin
 * ventana en una PC de la bodega). Devuelve null si trae scripts. */
export function prepararDocumento(html: string, titulo: string): string | null {
  if (/<script|<iframe|<object|<embed|<link|<base|javascript:/i.test(html)) return null;
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">`;
  const cabeza = `<meta charset="utf-8">${csp}<title>${titulo.replace(/[<>&"]/g, '')}</title>`;
  if (/<head[\s>]/i.test(html)) return html.replace(/<head([^>]*)>/i, `<head$1>${cabeza}`);
  if (/<html[\s>]/i.test(html)) return html.replace(/<html([^>]*)>/i, `<html$1><head>${cabeza}</head>`);
  return `<!doctype html><html lang="es"><head>${cabeza}</head><body>${html}</body></html>`;
}

/** Encola un trabajo con la impresora automática activa (si hay). Sin
 * impresora queda en_cola sin destino: el agente no lo toma hasta que se
 * configure una. */
export async function encolarTrabajo(env: Env, p: { otId: string; numero: string; documento: string; autor: string; clave: string }): Promise<string> {
  const imp = await env.DB.prepare('SELECT id FROM impresoras WHERE activa = 1 AND automatico = 1 ORDER BY nombre LIMIT 1').first<{ id: string }>();
  const id = crypto.randomUUID();
  await env.DB.prepare('INSERT OR IGNORE INTO impresion_trabajos (id, clave, ot_id, numero, version, impresora_id, documento, reimpresion, autor) VALUES (?, ?, ?, ?, 1, ?, ?, 0, ?)')
    .bind(id, p.clave, p.otId, p.numero, imp?.id ?? null, p.documento, p.autor).run();
  return id;
}

/** Emite a la cola las impresiones programadas vencidas. Lo llama el cron cada
 * 5 minutos. Idempotente: la clave del trabajo es programa + vencimiento, y el
 * UPDATE con la `proxima` en el WHERE garantiza un solo avance aunque corra
 * dos veces a la vez. Devuelve cuántas emitió. */
export async function emitirProgramadas(env: Env, ahoraMs = Date.now()): Promise<number> {
  let results: Record<string, unknown>[];
  try {
    ({ results } = await env.DB.prepare('SELECT * FROM impresion_programas WHERE activo = 1 AND proxima <= ?').bind(new Date(ahoraMs).toISOString()).all<Record<string, unknown>>());
  } catch (e) {
    if (esFaltaTabla(e)) return 0;
    throw e;
  }
  let n = 0;
  for (const p of results) {
    const vence = String(p.proxima), id = String(p.id);
    await encolarTrabajo(env, { otId: `${p.origen}:${p.ref_id}`, numero: String(p.numero || ''), documento: String(p.documento), autor: String(p.autor), clave: `prog|${id}|${vence}` });
    let sig: number | null = null;
    if (p.tipo === 'semanal') {
      let dias: number[] = [];
      try { dias = JSON.parse(String(p.dias)); } catch { /* sin días: se desactiva */ }
      sig = proximaOcurrencia(dias, String(p.hora), Math.max(ahoraMs, Date.parse(vence)));
    }
    const r = await env.DB.prepare('UPDATE impresion_programas SET proxima = ?, activo = ?, emisiones = emisiones + 1, ultima = ? WHERE id = ? AND proxima = ? AND activo = 1')
      .bind(sig ? new Date(sig).toISOString() : vence, sig ? 1 : 0, new Date(ahoraMs).toISOString(), id, vence).run();
    if ((r.meta?.changes ?? 0) > 0) n++;
  }
  return n;
}

export interface ContextoImprimir { sub: string; req: Request; env: Env; email: string; puedeEditar: boolean }

const SIN_TABLA = { error: 'base_sin_inicializar', detalles: ['Falta crear las tablas de impresión (migraciones 0010 y 0011).'] } as const;

export async function rutasImprimir(c: ContextoImprimir): Promise<Response | null> {
  const { sub, req, env } = c;
  if (!sub.startsWith('/imprimir')) return null;
  try {
    if (sub === '/imprimir' && req.method === 'GET') {
      const q = new URL(req.url).searchParams;
      const origen = q.get('origen'), ref = q.get('id');
      const filtro = origen && ref ? `${origen}:${ref}` : null;
      const [t, p] = await env.DB.batch([
        env.DB.prepare(`SELECT id, ot_id, numero, estado, error, intentos, creado, actualizado, impresora_id FROM impresion_trabajos WHERE ot_id LIKE '%:%'${filtro ? ' AND ot_id = ?' : ''} ORDER BY creado DESC LIMIT 100`)
          .bind(...(filtro ? [filtro] : [])),
        env.DB.prepare(`SELECT id, origen, ref_id, numero, tipo, proxima, dias, hora, emisiones, ultima, autor FROM impresion_programas WHERE activo = 1${filtro ? ' AND origen = ? AND ref_id = ?' : ''} ORDER BY proxima LIMIT 100`)
          .bind(...(filtro ? [origen, ref] : [])),
      ]);
      return json(200, { trabajos: t.results, programas: (p.results as Record<string, unknown>[]).map((x) => ({ ...x, dias: JSON.parse(String(x.dias || '[]')) })), puedeEditar: c.puedeEditar });
    }
    if (req.method !== 'POST') return null;
    if (!c.puedeEditar) return json(403, { error: 'sin_permiso', detalles: ['Solo un editor puede imprimir o programar órdenes.'] });
    let b: Record<string, unknown>;
    try { const x = await req.json(); if (!esObj(x)) throw new Error('no objeto'); b = x; } catch { return json(400, { error: 'impresion_invalida', detalles: ['JSON inválido.'] }); }
    const malo = (m: string) => json(400, { error: 'impresion_invalida', detalles: [m] });

    if (sub === '/imprimir') {
      if (!(ORIGENES as readonly string[]).includes(b.origen as string)) return malo('Origen inválido.');
      if (typeof b.id !== 'string' || !b.id || b.id.length > 200) return malo('Falta el id de la orden.');
      const numero = typeof b.numero === 'string' ? b.numero.trim().slice(0, 40) : '';
      if (typeof b.html !== 'string' || !b.html.trim() || b.html.length > MAX_HTML) return malo('Documento vacío o demasiado grande.');
      const doc = prepararDocumento(b.html, `OT ${numero}`);
      if (!doc) return malo('El documento no puede traer scripts ni recursos externos.');
      const otId = `${b.origen}:${b.id}`;
      const ahora = Date.now();

      let tipo: 'unica' | 'semanal' | null = null, proxima = 0, dias: number[] = [], hora = '';
      if (b.dias !== undefined) {
        dias = Array.isArray(b.dias) ? [...new Set(b.dias.map(Number))].sort() : [];
        hora = typeof b.hora === 'string' ? b.hora : '';
        if (!dias.length || dias.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) return malo('Elegí al menos un día de la semana.');
        const sig = proximaOcurrencia(dias, hora, ahora);
        if (!sig) return malo('Hora inválida (HH:MM).');
        tipo = 'semanal'; proxima = sig;
      } else if (b.programada_para !== undefined && b.programada_para !== null && b.programada_para !== '') {
        const t = typeof b.programada_para === 'string' ? Date.parse(b.programada_para) : NaN;
        if (!Number.isFinite(t)) return malo('Fecha y hora inválidas.');
        if (t < ahora - 60_000) return malo('Esa fecha y hora ya pasaron.');
        tipo = 'unica'; proxima = t;
      }

      if (!tipo) {
        const id = await encolarTrabajo(env, { otId, numero, documento: doc, autor: c.email, clave: `ord|${otId}|${crypto.randomUUID()}` });
        return json(200, { trabajo: { id, estado: 'en_cola' } });
      }
      const id = crypto.randomUUID();
      await env.DB.prepare('INSERT INTO impresion_programas (id, origen, ref_id, numero, documento, tipo, proxima, dias, hora, activo, emisiones, autor, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)')
        .bind(id, b.origen, b.id, numero, doc, tipo, new Date(proxima).toISOString(), JSON.stringify(dias), hora, c.email, new Date(ahora).toISOString()).run();
      return json(200, { programa: { id, tipo, proxima: new Date(proxima).toISOString(), dias, hora } });
    }

    const id = typeof b.id === 'string' ? b.id : '';
    if (sub === '/imprimir/confirmar') {
      const r = await env.DB.prepare("UPDATE impresion_trabajos SET estado = 'confirmado', actualizado = datetime('now') WHERE id = ? AND ot_id LIKE '%:%' AND estado = 'enviado'").bind(id).run();
      return (r.meta?.changes ?? 0) > 0 ? json(200, { ok: true })
        : json(409, { error: 'no_confirmable', detalles: ['Solo se confirma un trabajo que el agente ya envió a la impresora.'] });
    }
    if (sub === '/imprimir/cancelar') {
      const r = await env.DB.prepare("UPDATE impresion_trabajos SET estado = 'cancelado', actualizado = datetime('now') WHERE id = ? AND ot_id LIKE '%:%' AND estado IN ('en_cola', 'error')").bind(id).run();
      return (r.meta?.changes ?? 0) > 0 ? json(200, { ok: true })
        : json(409, { error: 'no_cancelable', detalles: ['Solo se cancela un trabajo en cola o con error.'] });
    }
    if (sub === '/imprimir/programa/cancelar') {
      const r = await env.DB.prepare('UPDATE impresion_programas SET activo = 0 WHERE id = ? AND activo = 1').bind(id).run();
      return (r.meta?.changes ?? 0) > 0 ? json(200, { ok: true }) : json(404, { error: 'no_encontrada' });
    }
  } catch (e) {
    if (esFaltaTabla(e)) return json(503, SIN_TABLA);
    throw e;
  }
  return null;
}
