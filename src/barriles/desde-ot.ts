/**
 * Inventario de barriles actualizado desde la confirmación de una OT de Lotes.
 *
 * Una OT de Lotes no trae números de barrica: dice "17 barricas" (cuántas), no
 * "cuáles". Los números salen de los escaneos que el escáner anotó con el
 * número de la OT (llenados y vaciados) y de las barricas merma que se cargan
 * al confirmar. Con eso el cliente (public/lotes/js/ot-barricas.js) arma la
 * lista de cambios y este módulo la aplica al documento 'barriles' sin tocar
 * nada más que el estado de cada barrica. Una OT sin escaneos ni mermas no toca
 * el inventario (solo tanques).
 *
 * Reglas iguales a las de escribirFila() del cliente (public/barriles/js/inventario.js):
 *   VACIO        lote '', cosecha '', litros 0
 *   LLENO        lote obligatorio; litros = capacidad si la barrica tiene una
 *   MERMO        lote obligatorio; litros = los que dice el cambio
 * No se crean barricas nuevas: las que no figuran se informan.
 */
import { identidad, puedeEscribir } from '../auth';
import { historialUsos, registrarUso } from './usos-inventario';
import { json } from '../respuestas';
import { claveOT } from '../lotes/motores/barriles-lote';
import { escribir, leer, snapshotBarriles, type Documento } from './rutas';

export type EstadoBarrica = 'LLENO' | 'MERMO' | 'VACIO';
const ESTADOS: EstadoBarrica[] = ['LLENO', 'MERMO', 'VACIO'];

export interface CambioBarrica {
  num: string;
  estado: EstadoBarrica;
  lote?: string;
  litros?: number | null;
  /** Fecha (YYYY-MM-DD) del hecho; si la fila ya tiene una más nueva, no se pisa. */
  fecha?: string;
}

export interface ResultadoCambios {
  aplicadas: string[];
  sinCambio: string[];
  inexistentes: string[];
  /** La fila ya decía algo posterior a la fecha del cambio: no se tocó. */
  viejas: string[];
}

const txt = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const numero = (v: unknown): number | null => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/** Valida la forma de los cambios. Devuelve los problemas (vacío = válidos). */
export function validarCambios(cambios: unknown): { cambios: CambioBarrica[]; problemas: string[] } {
  const problemas: string[] = [];
  if (!Array.isArray(cambios)) return { cambios: [], problemas: ['cambios tiene que ser una lista'] };
  const out = new Map<string, CambioBarrica>();
  for (const c of cambios) {
    if (!c || typeof c !== 'object') { problemas.push('un cambio no es un objeto'); continue; }
    const x = c as Record<string, unknown>;
    const num = txt(x.num);
    const estado = txt(x.estado).toUpperCase() as EstadoBarrica;
    if (!num) { problemas.push('un cambio no trae número de barrica'); continue; }
    if (!ESTADOS.includes(estado)) { problemas.push(`barrica ${num}: estado desconocido (${txt(x.estado)})`); continue; }
    const lote = txt(x.lote);
    if (estado !== 'VACIO' && !lote) { problemas.push(`barrica ${num}: ${estado} necesita lote`); continue; }
    let litros: number | null = null;
    if (x.litros !== undefined && x.litros !== null && x.litros !== '') {
      litros = numero(x.litros);
      if (litros === null || litros < 0) { problemas.push(`barrica ${num}: litros inválidos`); continue; }
    }
    const fecha = txt(x.fecha);
    if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) { problemas.push(`barrica ${num}: fecha inválida`); continue; }
    // Si una barrica viene dos veces, vale la última.
    out.set(num, { num, estado, lote, litros, ...(fecha ? { fecha } : {}) });
  }
  return { cambios: [...out.values()], problemas };
}

/** Fecha de hoy en la bodega, YYYY-MM-DD. */
function fechaDe(ahora: number, tz = 'America/Argentina/Mendoza'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(ahora));
}

/**
 * Aplica los cambios al inventario (se muta en el lugar: pasale una copia si la
 * necesitás intacta). Solo cambia estado, lote, cosecha, litros, fecha, ts y por.
 * Idempotente: una barrica que ya está en el estado pedido no cuenta como cambio
 * ni se vuelve a sellar.
 */
export function aplicarCambiosInventario(
  inventario: unknown[],
  cambios: CambioBarrica[],
  autor: string,
  ahora: number,
  usosHistoricos: ReadonlyMap<string, number> = new Map(),
): ResultadoCambios {
  const res: ResultadoCambios = { aplicadas: [], sinCambio: [], inexistentes: [], viejas: [] };
  const filas = inventario.filter((f): f is Record<string, unknown> => !!f && typeof f === 'object');
  const porNum = new Map<string, Record<string, unknown>>();
  for (const f of filas) {
    const k = txt(f.num);
    if (k && !porNum.has(k)) porNum.set(k, f);
  }
  const cosechaDeLote = (lote: string, salvo: Record<string, unknown>): string | null => {
    const L = lote.toUpperCase();
    for (const f of filas) {
      if (f !== salvo && txt(f.lote).toUpperCase() === L && txt(f.cosecha)) return txt(f.cosecha);
    }
    return null;
  };

  for (const c of cambios) {
    const fila = porNum.get(c.num);
    if (!fila) { res.inexistentes.push(c.num); continue; }

    // Lo que quedaría en la fila.
    const cap = numero(fila.cap);
    let lote = '', cosecha = '', litros: unknown = fila.litros;
    if (c.estado === 'VACIO') {
      litros = 0;
    } else {
      lote = c.lote ?? '';
      cosecha = lote.toUpperCase() === txt(fila.lote).toUpperCase()
        ? txt(fila.cosecha)
        : (cosechaDeLote(lote, fila) ?? txt(fila.cosecha));
      if (c.estado === 'LLENO' && cap) litros = cap;
      else if (c.litros != null) litros = c.litros;
    }

    const igual = txt(fila.estado).toUpperCase() === c.estado
      && txt(fila.lote).toUpperCase() === lote.toUpperCase()
      && (numero(fila.litros) ?? 0) === (numero(litros) ?? 0);
    if (igual) { res.sinCambio.push(c.num); continue; }

    if (c.fecha && txt(fila.fecha) && txt(fila.fecha) > c.fecha) { res.viejas.push(c.num); continue; }

    registrarUso(fila, { estado: c.estado, lote }, c.fecha || fechaDe(ahora), usosHistoricos.get(c.num) ?? 0);
    fila.estado = c.estado;
    fila.lote = lote;
    fila.cosecha = cosecha;
    fila.litros = litros;
    fila.fecha = c.fecha || fechaDe(ahora);
    fila.ts = ahora;
    fila.por = autor || 'ot';
    res.aplicadas.push(c.num);
  }
  return res;
}

/**
 * POST /lotes/api/ot-barricas  { ot_n, cambios }
 * Lo llama la confirmación de la OT después de guardar Lotes. El permiso de
 * escritura en Lotes ya lo verificó el llamador; acá se exige también el de Barriles.
 */
const CAMPOS_FOTO = ['estado', 'lote', 'cosecha', 'litros', 'fecha', 'ts', 'por', 'usosBarrica', 'inicioUso'] as const;
/** Cómo estaba cada barril antes de aplicar la OT (para poder deshacerla). */
function fotosAntes(inventario: unknown[], nums: string[]): Map<string, Record<string, unknown>> {
  const quiero = new Set(nums), out = new Map<string, Record<string, unknown>>();
  for (const f of inventario) {
    if (!f || typeof f !== 'object') continue;
    const fila = f as Record<string, unknown>, n = txt(fila.num);
    if (!quiero.has(n) || out.has(n)) continue;
    const foto: Record<string, unknown> = { num: n };
    for (const k of CAMPOS_FOTO) if (Object.hasOwn(fila, k)) foto[k] = structuredClone(fila[k]);
    out.set(n, foto);
  }
  return out;
}

/**
 * Deshace en el inventario lo que aplicó una OT: vuelve cada barril a su foto
 * de antes, SOLO si nadie lo tocó después (sigue con el sello de esa OT).
 * Muta el inventario. Devuelve los revertidos y los que quedan como están.
 */
export function deshacerEnInventario(inventario: unknown[], antes: Record<string, unknown>[], ts: number) {
  const porNum = new Map<string, Record<string, unknown>>();
  for (const f of inventario) if (f && typeof f === 'object') { const k = txt((f as Record<string, unknown>).num); if (k && !porNum.has(k)) porNum.set(k, f as Record<string, unknown>); }
  const revertidos: string[] = [], quedan: string[] = [];
  for (const a of antes) {
    const n = txt(a.num), fila = porNum.get(n);
    if (!fila) continue;
    if (Number(fila.ts) !== ts) { quedan.push(n); continue; }
    for (const k of CAMPOS_FOTO) { if (Object.hasOwn(a, k)) fila[k] = structuredClone(a[k]); else delete fila[k]; }
    revertidos.push(n);
  }
  return { revertidos, quedan };
}

/**
 * POST /lotes/api/ot-barricas/deshacer  { ot_n }
 * Lo llama Lotes al deshacer o revertir una OT ya aplicada: los barriles vuelven
 * a como estaban antes de esa OT (según el historial de Barriles).
 */
export async function postOtBarricasDeshacer(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const origen = req.headers.get('Origin');
  if (origen && origen !== new URL(req.url).origin) return json(403, { error: 'origen_invalido' });
  const idB = await identidad(req, env, ctx, 'barriles');
  if (!puedeEscribir(idB)) return json(403, { error: 'sin_permiso', detalles: ['tu usuario no puede escribir en el Inventario de barricas: los barriles no se volvieron atrás.'] });
  let pedido: { ot_n?: unknown };
  try { pedido = (await req.json()) as typeof pedido; } catch { return json(400, { error: 'JSON invalido' }); }
  const otN = txt(pedido?.ot_n), clave = claveOT(otN);
  if (!clave) return json(400, { error: 'validacion', detalles: ['falta ot_n'] });
  const { results } = await env.DB.prepare(
    "SELECT detalle FROM historial WHERE modulo='barriles' AND resumen LIKE 'OT %' ORDER BY version DESC LIMIT 400").all<{ detalle: string }>();
  let reg: { ts: number; antes: Record<string, unknown>[] } | null = null;
  for (const row of results ?? []) {
    try {
      const d = JSON.parse(row.detalle);
      if (d && claveOT(d.ot) === clave && Array.isArray(d.antes) && d.antes.length && Number.isFinite(d.ts)) { reg = d; break; }
    } catch { /* fila vieja sin JSON */ }
  }
  if (!reg) return json(200, { revertidos: [], quedan: [], sin_registro: true });
  const autor = idB!.nombre ?? idB!.email;
  for (let intento = 0; intento < 3; intento++) {
    const doc = await leer(env);
    if (!Array.isArray(doc.estado?.inventario)) return json(200, { revertidos: [], quedan: [], sin_registro: true });
    const estado = structuredClone(doc.estado);
    const r = deshacerEnInventario(estado.inventario as unknown[], reg.antes, reg.ts);
    if (!r.revertidos.length) return json(200, { ...r, version: doc.version });
    const nuevo: Documento = { version: doc.version + 1, estado };
    if (!(await escribir(env, nuevo, idB!.email, doc.version))) continue;
    await env.DB.prepare(
      `INSERT INTO historial (modulo, version, ts, autor, email, resumen, detalle, forzado)
       VALUES (?, ?, datetime('now'), ?, ?, ?, ?, 0)`,
    ).bind('barriles', nuevo.version, autor, idB!.email, `OT ${otN} deshecha en Lotes: barricas vuelven atrás (${r.revertidos.length})`,
      JSON.stringify({ ot: otN, deshacer: true, revertidos: r.revertidos, quedan: r.quedan })).run();
    ctx.waitUntil(snapshotBarriles(env, nuevo));
    return json(200, { ...r, version: nuevo.version });
  }
  return json(409, { error: 'conflicto', detalles: ['el Mapa cambió varias veces seguidas: reintentá en unos segundos.'] });
}

/** Marca "Lotes" en las órdenes escaneadas de esa OT. Devuelve cuántas cambió. */
export function marcarLotesEnEscaneos(estado: Record<string, unknown>, otN: string): number {
  const clave = claveOT(otN);
  if (!clave || !Array.isArray(estado.escaneos)) return 0;
  let n = 0;
  for (const e of estado.escaneos as Record<string, unknown>[]) {
    if (!e || typeof e !== 'object' || claveOT(e.ot) !== clave) continue;
    const m = (e.marcas && typeof e.marcas === 'object' ? e.marcas : (e.marcas = {})) as Record<string, unknown>;
    if (m.lotes === true) continue;
    m.lotes = true; n++;
  }
  return n;
}

export async function postOtBarricas(
  req: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  const origen = req.headers.get('Origin');
  if (origen && origen !== new URL(req.url).origin) return json(403, { error: 'origen_invalido' });

  const idB = await identidad(req, env, ctx, 'barriles');
  if (!puedeEscribir(idB)) {
    return json(403, {
      error: 'sin_permiso',
      detalles: ['tu usuario no puede escribir en el Inventario de barricas: el Inventario no se actualizó.'],
    });
  }

  let pedido: { ot_n?: unknown; cambios?: unknown };
  try { pedido = (await req.json()) as typeof pedido; } catch { return json(400, { error: 'JSON invalido' }); }
  if (!pedido || typeof pedido !== 'object' || Array.isArray(pedido)) {
    return json(400, { error: 'validacion', detalles: ['el pedido tiene que ser un objeto'] });
  }
  const otN = txt(pedido.ot_n);
  if (!otN) return json(400, { error: 'validacion', detalles: ['falta ot_n'] });
  const { cambios, problemas } = validarCambios(pedido.cambios);
  if (problemas.length) return json(400, { error: 'validacion', detalles: problemas });
  if (!cambios.length) {
    const d = await leer(env);
    return json(200, { aplicadas: [], sinCambio: [], inexistentes: [], viejas: [], version: d.version });
  }

  const autor = idB!.nombre ?? idB!.email;
  // Compare-and-swap con reintento: los operarios escanean mientras tanto.
  for (let intento = 0; intento < 3; intento++) {
    const doc = await leer(env);
    if (!Array.isArray(doc.estado?.inventario)) {
      return json(409, { error: 'sin_inventario', detalles: ['el Inventario de barricas todavía no tiene inventario.'] });
    }
    const estado = structuredClone(doc.estado);
    const inventario = estado.inventario as unknown[];
    const fotos = fotosAntes(inventario, cambios.map((c) => c.num));
    const ahora = Date.now();
    const r = aplicarCambiosInventario(inventario, cambios, autor, ahora, historialUsos(estado.escaneos));
    const marcadas = marcarLotesEnEscaneos(estado, otN);
    if (!r.aplicadas.length && !marcadas) return json(200, { ...r, version: doc.version });

    const nuevo: Documento = { version: doc.version + 1, estado };
    if (!(await escribir(env, nuevo, idB!.email, doc.version))) continue; // otro escribió en el medio
    await env.DB.prepare(
      `INSERT INTO historial (modulo, version, ts, autor, email, resumen, detalle, forzado)
       VALUES (?, ?, datetime('now'), ?, ?, ?, ?, 0)`,
    ).bind(
      'barriles', nuevo.version, autor, idB!.email,
      `OT ${otN}: llenado/vaciado de barricas desde Lotes (${r.aplicadas.length})`,
      JSON.stringify({ ot: otN, clave: claveOT(otN), ts: ahora, aplicadas: r.aplicadas, inexistentes: r.inexistentes, viejas: r.viejas,
        antes: r.aplicadas.map((n) => fotos.get(n)).filter(Boolean) }),
    ).run();
    ctx.waitUntil(snapshotBarriles(env, nuevo));
    return json(200, { ...r, version: nuevo.version });
  }
  return json(409, { error: 'conflicto', detalles: ['el Mapa cambió varias veces seguidas: reintentá en unos segundos.'] });
}
