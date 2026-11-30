/**
 * Tablero de inicio: GET /api/tablero.
 *
 * Junta en una sola respuesta las alertas activas y el estado de las
 * configuraciones de los módulos en los que la persona tiene rol. No inventa
 * reglas: reutiliza las que ya existen.
 *
 *  - Prensas: mismos umbrales que la app y el reporte (public/shared/reglas-alertas.js)
 *    y mismo "último análisis" (public/prensas/js/reglas-lote.js). El armado de
 *    NO OK / vencido / próximo vive en app.js (evaluarLotes), que no es un módulo
 *    importable: acá se repite la comparación, con los mismos umbrales.
 *  - Lotes: el motor FML del tablero (src/lotes/motores/fml.ts, `evaluar`).
 *  - Órdenes: src/ordenes/resumen.ts.
 *  - Barriles: estado.carteles (cartel ⚠ REVISAR) y estado.pedidos sin `hecho`.
 *  - Vendimia: tablas vend_ot / vend_ingresos / impresoras.
 *
 * Un módulo que falla no tumba el tablero: devuelve una alerta "No se pudo
 * calcular" y los demás siguen. Cada documento se lee una sola vez y solo si la
 * persona tiene rol en ese módulo.
 */

import { emailDelUsuario, type Rol } from './auth';
import { json } from './respuestas';
import { evaluar, normalizarConfig, CONDICIONES } from './lotes/motores/fml';
import { hoyBodega } from './lotes/rutas';
import { resumenOrdenes } from './ordenes/resumen';
import { recortarAlUltimoAnio } from './prensas/anio-reporte';
import { CAMPOS_IDENTIFICACION } from './vendimia/flujo';
// @ts-ignore módulo JS de public/ sin declaraciones (script clásico compartido con el navegador)
import * as RA from '../public/shared/reglas-alertas.js';
// reglas-alertas.js es UMD: con `module` (tests) exporta; en el bundle del
// Worker no hay `module` y se cuelga de globalThis al importarse. Sin este
// puente la importación con nombre llega vacía en Cloudflare.
const RAapi: any = (RA as any).reglasAlertas ? RA : (RA as any).default?.reglasAlertas ? (RA as any).default : globalThis;
const reglasAlertas = (cfg: unknown) => RAapi.reglasAlertas(cfg);
const ALERTAS_DEFAULT = RAapi.ALERTAS_DEFAULT;
// @ts-ignore módulo JS de public/ sin declaraciones
import { ultimoAnalisis } from '../public/prensas/js/reglas-lote.js';

type Nivel = 'alto' | 'medio' | 'info';
type Obj = Record<string, unknown>;

export interface AlertaTablero {
  modulo: string;
  nivel: Nivel;
  titulo: string;
  detalle: string;
  cantidad: number;
  enlace: string;
}

export interface ConfigTablero {
  modulo: string;
  titulo: string;
  estado: string;
  valor: string;
  enlace: string;
  /** true si la configuración está en orden; el portal lo usa para el color. */
  ok: boolean;
}

interface Salida {
  alertas: AlertaTablero[];
  configuracion: ConfigTablero[];
}

const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const filas = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => !!x && typeof x === 'object') : []);
const num = (v: unknown): number | null => {
  if (v === '' || v == null) return null;
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isNaN(n) ? null : n;
};
const plural = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios);

async function leerDoc(env: Env, modulo: string): Promise<Obj | null> {
  const fila = await env.DB.prepare('SELECT json FROM documento WHERE modulo = ?')
    .bind(modulo)
    .first<{ json: string }>();
  return fila ? (JSON.parse(fila.json) as Obj) : null;
}

const noSePudo = (modulo: string, enlace: string): AlertaTablero => ({
  modulo, nivel: 'info', titulo: 'No se pudo calcular', cantidad: 0, enlace,
  detalle: 'Hubo un problema al revisar este módulo. Probá recargar; si sigue igual, avisá a quien administra la plataforma.',
});

// ------------------------------------------------------------------ Prensas

const mesDe = (a: Obj): number | null => {
  if (a.mes != null && a.mes !== '') return Number(a.mes);
  if (typeof a.fecha !== 'string') return null;
  const d = new Date(a.fecha + 'T00:00:00Z');
  return Number.isNaN(d.getTime()) ? null : d.getUTCMonth() + 1;
};

export function alertasPrensas(doc: Obj, hoy: number): { alertas: AlertaTablero[]; config: ConfigTablero[] } {
  const r = reglasAlertas(obj(doc.config)) as Record<string, number>;
  // Igual que el reporte: solo la vendimia más nueva.
  const d = recortarAlUltimoAnio(doc as Obj & { lotes: Obj[]; analisis: Obj[] });
  const porLote = new Map<number, Obj[]>();
  for (const a of filas(d.analisis)) {
    const k = Number(a.lote);
    if (!porLote.has(k)) porLote.set(k, []);
    porLote.get(k)!.push(a);
  }

  let noOk = 0, vencidos = 0, proximos = 0;
  for (const l of filas(d.lotes)) {
    if (num(l.litros) === 0) continue; // vaciado: no se analiza más
    const rows = (porLote.get(Number(l.lote)) ?? []).filter((x) => mesDe(x) != null);
    if (!rows.length) continue;
    const ult = ultimoAnalisis(rows) as Obj;
    const ph = num(ult.ph), av = num(ult.av), gl = num(ult.gluc), ma = num(ult.malico);
    const fallo =
      (ph != null && ph > r.ph_max) ||
      (av != null && (av >= r.av_max || av === -999)) ||
      (gl != null && gl > r.gluc_max) ||
      (ma != null && ma > r.malico_max);
    if (fallo) noOk++;
    if (typeof ult.fecha === 'string') {
      const t = Date.parse(ult.fecha + 'T00:00:00Z');
      if (!Number.isNaN(t)) {
        const dias = Math.round((hoy - t) / 86400000);
        if (dias > r.vencido_dias) vencidos++;
        else if (dias >= r.proximo_dias) proximos++;
      }
    }
  }

  const alertas: AlertaTablero[] = [];
  if (noOk) alertas.push({
    modulo: 'prensas', nivel: 'alto', cantidad: noOk, enlace: '/prensas/#dashboard',
    titulo: `${noOk} ${plural(noOk, 'lote NO OK', 'lotes NO OK')}`,
    detalle: 'Su último análisis supera algún criterio de calidad (pH, AV, Gluc/Fruc o málico).',
  });
  if (vencidos) alertas.push({
    modulo: 'prensas', nivel: 'medio', cantidad: vencidos, enlace: '/prensas/#dashboard',
    titulo: `${vencidos} ${plural(vencidos, 'análisis vencido', 'análisis vencidos')}`,
    detalle: `Pasaron más de ${r.vencido_dias} días desde el último análisis.`,
  });
  if (proximos) alertas.push({
    modulo: 'prensas', nivel: 'info', cantidad: proximos, enlace: '/prensas/#dashboard',
    titulo: `${proximos} ${plural(proximos, 'lote próximo a vencer', 'lotes próximos a vencer')}`,
    detalle: `Entre ${r.proximo_dias} y ${r.vencido_dias} días sin análisis.`,
  });

  const defecto = ALERTAS_DEFAULT as Record<string, number>;
  const cambiados = Object.keys(defecto).filter((k) => r[k] !== defecto[k]);
  const config: ConfigTablero[] = [{
    modulo: 'prensas', titulo: 'Criterios de alerta de Prensas', enlace: '/prensas/#config',
    estado: cambiados.length ? 'personalizados' : 'por defecto', ok: true,
    valor: cambiados.length
      ? `${cambiados.length} ${plural(cambiados.length, 'criterio modificado', 'criterios modificados')}`
      : `pH máx. ${r.ph_max} · AV máx. ${r.av_max} g/L · vencido a ${r.vencido_dias} días`,
  }];
  return { alertas, config };
}

// -------------------------------------------------------------------- Lotes

/** Nivel de cada condición del tablero de Lotes (criterio del tablero de inicio). */
const NIVEL_CONDICION: Record<string, Nivel> = {
  sin_analisis_valido: 'alto',
  frecuencia_vencida: 'alto',
  av_alerta: 'alto',
  so2_caida_alerta: 'alto',
  control_proceso_pendiente: 'medio',
  reanalisis_correccion: 'medio',
  so2_no_ok: 'medio',
  ph_no_ok: 'medio',
  no_lleno: 'medio',
  fa_no_finalizada: 'info',
  fml_no_finalizada: 'info',
  datos_operativos_incompletos: 'info',
};

function alertasLotes(doc: Obj, hoy: number): { alertas: AlertaTablero[]; config: ConfigTablero[] } {
  const res = evaluar(normalizarConfig(doc), hoy);
  const alertas: AlertaTablero[] = [];
  for (const [cond, a] of Object.entries(res.alarmas)) {
    if (!a.cantidad) continue;
    const meta = CONDICIONES[cond];
    alertas.push({
      modulo: 'lotes', nivel: NIVEL_CONDICION[cond] ?? 'info', cantidad: a.cantidad, enlace: '/lotes/#tablero',
      titulo: `${a.cantidad} · ${meta?.etiqueta ?? cond}`,
      detalle: a.accion ? `Acción sugerida: ${a.accion}.` : 'Lotes activos que cumplen esta condición.',
    });
  }
  const orden = { alto: 0, medio: 1, info: 2 } as const;
  alertas.sort((x, y) => orden[x.nivel] - orden[y.nivel] || y.cantidad - x.cantidad);

  // Techo de SO₂ libre vigente (config.criterios_fml.default.so2_libre_techo).
  const cfg = obj(obj(doc.config).criterios_fml);
  const crudo = num(obj(cfg.default).so2_libre_techo);
  const guardado = crudo !== null && crudo > 0;
  const techo = guardado ? Math.min(40, crudo as number) : 40;
  const conOverride = [cfg.por_variedad, cfg.por_proyecto].some((m) =>
    Object.values(obj(m)).some((v) => num(obj(v).so2_libre_techo) !== null));
  const config: ConfigTablero[] = [{
    modulo: 'lotes', titulo: 'Techo de SO₂ libre', enlace: '/lotes/#config', ok: true,
    estado: guardado ? 'configurado' : 'valor por defecto',
    valor: `${techo} ppm${conOverride ? ' (con excepciones por variedad o proyecto)' : ''}`,
  }];
  return { alertas, config };
}

// ------------------------------------------------------------------ Órdenes

function alertasOrdenes(modulo: 'prensas' | 'lotes', doc: Obj): AlertaTablero[] {
  const pendientes = resumenOrdenes(modulo, doc).filter((o) => o.estado === 'pendiente').length;
  if (!pendientes) return [];
  return [{
    modulo: 'ordenes', nivel: 'medio', cantidad: pendientes,
    enlace: `/ordenes/?v=pendientes&modulo=${modulo}`,
    titulo: `${pendientes} ${plural(pendientes, 'OT pendiente', 'OT pendientes')} de ${modulo === 'lotes' ? 'Lotes' : 'Prensas'}`,
    detalle: 'Órdenes emitidas que todavía no se ejecutaron ni se anularon.',
  }];
}

// ----------------------------------------------------------------- Barriles

function alertasBarriles(doc: Obj): AlertaTablero[] {
  // El documento es { version, estado: {...} }.
  const estado = obj(doc.estado);
  const alertas: AlertaTablero[] = [];
  const revisar = new Set(filas(estado.carteles).map((c) => String(c.num))).size;
  if (revisar) alertas.push({
    modulo: 'barriles', nivel: 'medio', cantidad: revisar, enlace: '/barriles/#inventario',
    titulo: `${revisar} ${plural(revisar, 'vasija para revisar', 'vasijas para revisar')}`,
    detalle: 'Tienen un cartel ⚠ REVISAR: el inventario y una orden o el Excel no coinciden.',
  });
  const pedidos = filas(estado.pedidos).filter((p) => !p.hecho).length;
  if (pedidos) alertas.push({
    modulo: 'barriles', nivel: 'info', cantidad: pedidos, enlace: '/barriles/#pedidos',
    titulo: `${pedidos} ${plural(pedidos, 'pedido de rótulos sin imprimir', 'pedidos de rótulos sin imprimir')}`,
    detalle: 'Rótulos pedidos para reimprimir que todavía no se atendieron.',
  });
  return alertas;
}

// ---------------------------------------------------------------- Vendimia

async function vendimia(env: Env): Promise<Salida> {
  const ahora = new Date();
  const ahoraIso = ahora.toISOString();
  const en24h = new Date(ahora.getTime() + 24 * 3600000).toISOString();
  const [emitidas, bloqueadas, proximas, ingresos, imp] = await env.DB.batch([
    env.DB.prepare("SELECT COUNT(*) AS n FROM vend_ot WHERE estado = 'emitida'"),
    env.DB.prepare("SELECT COUNT(*) AS n FROM vend_ot WHERE estado = 'borrador' AND programada_para IS NOT NULL AND programada_para <> ''"),
    env.DB.prepare("SELECT COUNT(*) AS n FROM vend_ot WHERE estado = 'programada' AND programada_para > ? AND programada_para <= ?").bind(ahoraIso, en24h),
    env.DB.prepare("SELECT informacion_id FROM vend_ingresos WHERE estado <> 'finalizado'"),
    env.DB.prepare('SELECT COUNT(*) AS total, COALESCE(SUM(activa), 0) AS activas FROM impresoras'),
  ]);
  const n = (r: D1Result) => Number((r.results[0] as { n?: number } | undefined)?.n ?? 0);

  const incompletos = (ingresos.results as { informacion_id: string }[]).filter((f) => {
    let info: Obj = {};
    try { info = obj(JSON.parse(f.informacion_id || '{}')); } catch { /* informacion_id ilegible = incompleta */ }
    if (info.demo) return false;
    return CAMPOS_IDENTIFICACION.some((k) => !String(info[k] ?? '').trim());
  }).length;

  const alertas: AlertaTablero[] = [];
  const e = n(emitidas), b = n(bloqueadas), p = n(proximas);
  if (b) alertas.push({
    modulo: 'vendimia', nivel: 'alto', cantidad: b, enlace: '/vendimia/',
    titulo: `${b} ${plural(b, 'OT bloqueada', 'OT bloqueadas')}`,
    detalle: 'Están en borrador con fecha programada: faltan datos de la receta para poder aprobarlas.',
  });
  if (e) alertas.push({
    modulo: 'vendimia', nivel: 'medio', cantidad: e, enlace: '/vendimia/',
    titulo: `${e} ${plural(e, 'OT emitida sin ejecutar', 'OT emitidas sin ejecutar')}`,
    detalle: 'Ya se emitieron y todavía nadie las ejecutó.',
  });
  if (incompletos) alertas.push({
    modulo: 'vendimia', nivel: 'medio', cantidad: incompletos, enlace: '/vendimia/',
    titulo: `${incompletos} ${plural(incompletos, 'lote con Información ID incompleta', 'lotes con Información ID incompleta')}`,
    detalle: 'Lotes sin finalizar a los que les faltan datos de identificación.',
  });
  if (p) alertas.push({
    modulo: 'vendimia', nivel: 'info', cantidad: p, enlace: '/vendimia/',
    titulo: `${p} ${plural(p, 'OT programada', 'OT programadas')} en las próximas 24 h`,
    detalle: 'Se emiten solas a la hora programada.',
  });

  const total = Number((imp.results[0] as { total?: number } | undefined)?.total ?? 0);
  const activas = Number((imp.results[0] as { activas?: number } | undefined)?.activas ?? 0);
  const agente = !!(env as unknown as { IMPRESION_TOKEN?: string }).IMPRESION_TOKEN;
  const config: ConfigTablero[] = [
    {
      modulo: 'vendimia', titulo: 'Impresoras', enlace: '/vendimia/', ok: activas > 0,
      estado: activas > 0 ? 'activas' : total ? 'sin impresoras activas' : 'sin impresoras cargadas',
      valor: `${activas} de ${total} ${plural(total, 'activa', 'activas')}`,
    },
    {
      modulo: 'vendimia', titulo: 'Agente de impresión', enlace: '/vendimia/', ok: agente,
      estado: agente ? 'configurado' : 'sin configurar',
      valor: agente ? 'Token presente' : 'Falta el secreto IMPRESION_TOKEN',
    },
  ];
  return { alertas, configuracion: config };
}

// ------------------------------------------------------------------ handler

export async function rutaTablero(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'GET') return json(405, { error: 'metodo_no_permitido' });
  const email = await emailDelUsuario(req, env);
  if (!email) {
    return json(401, {
      error: 'sin_sesion',
      detalles: ['Tu sesión no está iniciada o venció.', 'Ingresá nuevamente desde /login.html.'],
    });
  }

  const { results } = await env.DB.prepare('SELECT modulo, rol FROM perfiles WHERE email = ?')
    .bind(email)
    .all<{ modulo: string; rol: Rol }>();
  const roles = new Map((results ?? []).map((r) => [r.modulo, r.rol]));
  const tiene = (m: string) => roles.has(m);

  const hoy = hoyBodega(env.TZ_BODEGA);
  // Cada documento se lee una vez y en paralelo; un fallo queda en su promesa.
  const lectura = (m: string) => (tiene(m) ? leerDoc(env, m) : Promise.resolve(null));
  const [dPrensas, dLotes, dBarriles] = await Promise.allSettled([lectura('prensas'), lectura('lotes'), lectura('barriles')]);

  const salida: Salida = { alertas: [], configuracion: [] };
  const sumar = (s: Partial<Salida>) => {
    salida.alertas.push(...(s.alertas ?? []));
    salida.configuracion.push(...(s.configuracion ?? []));
  };
  // Corre `fn` con el documento leído; si la lectura o el cálculo fallan, solo ese bloque cae.
  const bloque = (modulo: string, enlace: string, doc: PromiseSettledResult<Obj | null>, fn: (d: Obj) => Partial<Salida> | void, sinFila: Obj | null = null) => {
    try {
      if (doc.status === 'rejected') throw doc.reason;
      const d = doc.value ?? sinFila;
      if (d) { const s = fn(d); if (s) sumar(s); }
    } catch (err) {
      console.error('tablero', modulo, err);
      salida.alertas.push(noSePudo(modulo, enlace));
    }
  };

  bloque('prensas', '/prensas/', dPrensas, (d) => {
    const r = alertasPrensas(d, hoy);
    return { alertas: r.alertas, configuracion: r.config };
  }, tiene('prensas') ? {} : null);
  bloque('lotes', '/lotes/', dLotes, (d) => {
    const r = alertasLotes(d, hoy);
    return { alertas: r.alertas, configuracion: r.config };
  }, tiene('lotes') ? {} : null);
  // Órdenes: se calculan sobre los mismos documentos, sin releerlos.
  bloque('ordenes', '/ordenes/', dPrensas, (d) => ({ alertas: alertasOrdenes('prensas', d) }));
  bloque('ordenes', '/ordenes/', dLotes, (d) => ({ alertas: alertasOrdenes('lotes', d) }));
  bloque('barriles', '/barriles/', dBarriles, (d) => ({ alertas: alertasBarriles(d) }));

  if (tiene('vendimia')) {
    try { sumar(await vendimia(env)); }
    catch (err) { console.error('tablero vendimia', err); salida.alertas.push(noSePudo('vendimia', '/vendimia/')); }
  }

  const orden = { alto: 0, medio: 1, info: 2 } as const;
  salida.alertas.sort((a, b) => orden[a.nivel] - orden[b.nivel]);

  return json(200, { generado: new Date().toISOString(), ...salida });
}
