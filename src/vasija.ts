/**
 * GET /api/vasija?num=X[&tipo=tanque|barrica]
 *
 * Lo que muestra el tablero de una vasija al escanear su QR
 * (public/inventario/vasija.html). Junta, de solo lectura:
 *   - tanque / vasija fija: padrón de Lotes (documento `lotes`)
 *   - barrica: inventario de Barriles (documento `barriles`)
 *
 * Cada parte exige el rol del módulo de donde sale el dato (lector basta).
 * La respuesta es mínima: nada de usuarios, perfiles ni historial interno.
 * Un campo que viene de un usuario es texto plano; la pantalla lo escapa.
 */
import { identidad, puedeLeer } from './auth';
import { json } from './respuestas';
import { datosFicha } from './lotes/vistas';
import { hoyBodega } from './lotes/rutas';

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const filas = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') as Obj[] : []);
const txt = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const numero = (v: unknown): number | null => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/** "T 201", "201", "tq201" -> "201". Sin dígitos: el texto en mayúsculas. */
export function normalizarNumVasija(x: unknown): string {
  const s = txt(x);
  const d = s.replace(/\D/g, '');
  return d || s.toUpperCase().replace(/\s+/g, '');
}

const ENVASE_CON_CANTIDAD = /^\s*\d+\s*(?:x\s*)?(?:t\s*(?:50|200|500)\b|barric)/i;
const TONEL_SUELTO = /^\s*t\s*(50|200|500)\s*$/i;
/** Números de tanque que nombra un texto como "H 170 + Barricas" (-> ['170']). */
export function numerosDeTanque(texto: unknown, lote?: Obj): string[] {
  const out: string[] = [];
  for (const parte of txt(texto).split('+')) {
    if (/barric/i.test(parte) || ENVASE_CON_CANTIDAD.test(parte)) continue;
    const suelto = parte.match(TONEL_SUELTO);
    if (suelto && (suelto[1] !== '200' || (numero(lote?.cap200) ?? 0) > 0)) continue;
    for (const d of parte.match(/\d+/g) ?? []) if (!out.includes(d)) out.push(d);
  }
  return out;
}

/** Litros del lote que están en un tanque (misma regla que envases.js). */
function litrosEnTanque(l: Obj): number {
  const g = numero(l.vasija_grande) ?? 0;
  if (g > 0) return g;
  if (['cap500', 'cap225', 'cap200', 'cap50'].some((k) => (numero(l[k]) ?? 0) > 0)) return 0;
  const total = numero(l.litros_actuales) ?? 0;
  return total > 0 && numerosDeTanque(l.vasija_actual, l).length ? total : 0;
}

const estadoPorEtapa = (etapa: string) => (etapa === 'ingreso' ? 'MOSTO' : etapa === 'fa' ? 'FERMENTANDO' : 'VINO TERMINADO');

/** ¿La OT pendiente nombra a esta vasija (destino, vasijas manuales o lotes que la ocupan)? */
function otToca(ot: Obj, num: string, lotesAqui: Set<string>): boolean {
  const nombra = (t: unknown) => numerosDeTanque(t).includes(num);
  if (nombra(ot.destino)) return true;
  for (const l of filas(ot.lotes)) {
    if (nombra(l.vasijas_manual) || nombra(l.destino) || nombra(l.destino_real)) return true;
    if (lotesAqui.has(txt(l.lote))) return true;
  }
  const destinos = filas(obj(ot.achique).destinos);
  return destinos.some((d) => d.tipo === 'tanque' && normalizarNumVasija(d.num) === num);
}

async function leerDoc(env: Env, modulo: 'lotes' | 'barriles'): Promise<Obj | null> {
  const f = await env.DB.prepare('SELECT json FROM documento WHERE modulo = ?').bind(modulo).first<{ json: string }>();
  if (!f) return null;
  try { return JSON.parse(f.json) as Obj; } catch { return null; }
}

function ultimoAnalisis(a: Obj | null) {
  if (!a) return null;
  const x = obj(a.analisis);
  return {
    fecha: txt(x.fecha_analisis),
    so2_libre: numero(x.so2_libre), ph: numero(x.ph), av: numero(x.av),
    fuera: Array.isArray(a.fuera) ? (a.fuera as unknown[]).map(txt) : [],
  };
}

function fichaDeLote(datosLotes: Obj, lote: string, hoy: number) {
  const ficha = datosFicha(datosLotes, lote, hoy);
  if (!ficha) return null;
  return {
    etapa: txt(ficha.etapa),
    ultimo_analisis: ultimoAnalisis((ficha.ultimo_analisis as Obj | null) ?? null),
  };
}

function tableroTanque(num: string, datos: Obj, hoy: number) {
  const padron = filas(datos.vasijas);
  const v = padron.find((x) => normalizarNumVasija(x.num) === num) ?? null;
  const activa = !!v && v.activa !== false;
  const lotes = filas(datos.lotes);
  const ocupantes = lotes.filter((l) => {
    if (!((numero(l.litros_actuales) ?? 0) > 0) || !(litrosEnTanque(l) > 0)) return false;
    return numerosDeTanque(l.vasija_actual, l).includes(num);
  });
  const enVarias = ocupantes.length > 1;
  const ocupa = ocupantes.map((l) => ({
    lote: txt(l.lote), variedad: txt(l.variedad), id_texto: txt(l.id_texto), etapa: txt(l.etapa),
    litros: enVarias ? null : litrosEnTanque(l),
  }));
  const litros = enVarias ? null : ocupa.reduce((s, o) => s + (o.litros ?? 0), 0);

  // Última fila de recorrida que mide esta vasija (estado a mano, observaciones).
  let ultima: Obj | null = null;
  const recorridas = filas(datos.recorridas)
    .map((r, i) => ({ r, i }))
    .sort((a, b) => txt(a.r.fecha).localeCompare(txt(b.r.fecha)) || a.i - b.i);
  for (const { r } of recorridas) {
    for (const f of filas(r.filas)) if (normalizarNumVasija(f.vasija) === num) ultima = { ...f, fecha: txt(r.fecha) };
  }

  const lotesAqui = new Set(ocupa.map((o) => o.lote));
  const pendientes = filas(datos.ordenes_trabajo).filter((o) => o.estado === 'pendiente' && otToca(o, num, lotesAqui));
  const ot_pendientes = pendientes.slice(0, 10).map((o) => ({
    ot: txt(o.ot), plantilla: txt(o.plantilla), fecha: txt(o.fecha),
  }));

  let estado: string;
  if (ultima && txt(ultima.estado_manual)) estado = txt(ultima.estado_manual);
  else if (pendientes.length) estado = `TRASIEGO (OT ${txt(pendientes[0].ot)})`;
  else if (!ocupa.length) estado = 'VACÍA';
  else estado = estadoPorEtapa(ocupa[0].etapa);

  const principal = ocupa[0]?.lote ?? '';
  const ficha = principal ? fichaDeLote(datos, principal, hoy) : null;

  // Últimos movimientos que nombran la vasija o a un lote que está en ella.
  const movs = filas(datos.movimientos)
    .filter((m) => txt(m.estado) !== 'pendiente')
    .filter((m) => numerosDeTanque(m.vasija_origen).includes(num) || numerosDeTanque(m.vasija_destino).includes(num)
      || (!!txt(m.lote) && lotesAqui.has(txt(m.lote))))
    .sort((a, b) => txt(b.fecha).localeCompare(txt(a.fecha)))
    .slice(0, 8)
    .map((m) => ({
      fecha: txt(m.fecha), tipo: txt(m.tipo), lote: txt(m.lote), lote_destino: txt(m.lote_destino),
      vasija_origen: txt(m.vasija_origen), vasija_destino: txt(m.vasija_destino), ot: txt(m.ot),
      litros: numero(m.litros),
    }));

  return {
    tipo: 'tanque' as const, num,
    vasija: { tipo: txt(v?.tipo), cap_real: numero(v?.cap_real), en_padron: activa, fuera_padron: !activa },
    estado, litros, lotes: ocupa,
    variedad: [...new Set(ocupa.map((o) => o.variedad).filter(Boolean))].join(' + '),
    lote: ocupa.map((o) => o.lote).join(' + '),
    etapa: ficha?.etapa ?? '',
    ultimo_analisis: ficha?.ultimo_analisis ?? null,
    observacion: txt(ultima?.obs), ultima_recorrida: txt(ultima?.fecha),
    ot_pendientes, movimientos: movs,
  };
}

function tableroBarrica(num: string, fila: Obj, doc: Obj, datosLotes: Obj | null, hoy: number) {
  const lote = txt(fila.lote);
  const ficha = lote && datosLotes ? fichaDeLote(datosLotes, lote, hoy) : null;
  const lf = lote && datosLotes
    ? filas(datosLotes.lotes).find((l) => txt(l.lote) === lote) ?? null : null;
  const cinta = obj(fila.cinta_roja);

  // OT pendientes de Lotes que tocan el lote de la barrica.
  const ot_pendientes = lote && datosLotes
    ? filas(datosLotes.ordenes_trabajo)
        .filter((o) => o.estado === 'pendiente' && filas(o.lotes).some((l) => txt(l.lote) === lote))
        .slice(0, 10).map((o) => ({ ot: txt(o.ot), plantilla: txt(o.plantilla), fecha: txt(o.fecha) }))
    : [];

  const movimientos = filas(doc.escaneos)
    .filter((e) => Array.isArray(e.codigos) && (e.codigos as unknown[]).map(txt).includes(num))
    .sort((a, b) => txt(b.fecha).localeCompare(txt(a.fecha)))
    .slice(0, 8)
    .map((e) => ({ fecha: txt(e.fecha), tipo: txt(e.tipo), lote: txt(e.lote), ot: txt(e.ot) }));

  return {
    tipo: 'barrica' as const, num,
    vasija: { tipo: 'BARRICA', cap_real: numero(fila.cap), marca: txt(fila.marca), en_padron: true, fuera_padron: false },
    estado: txt(fila.estado), litros: numero(fila.litros),
    lotes: lote ? [{ lote, variedad: txt(lf?.variedad), id_texto: txt(lf?.id_texto), etapa: txt(lf?.etapa), litros: numero(fila.litros) }] : [],
    variedad: txt(lf?.variedad), lote, etapa: ficha?.etapa ?? '',
    cosecha: txt(fila.cosecha), fecha: txt(fila.fecha),
    cinta_roja: txt(cinta.motivo) ? { motivo: txt(cinta.motivo), fecha: txt(cinta.fecha) } : null,
    ultimo_analisis: ficha?.ultimo_analisis ?? null,
    ot_pendientes, movimientos,
  };
}

export async function rutaVasija(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (req.method !== 'GET') return json(405, { error: 'metodo_no_permitido' });
  const url = new URL(req.url);
  const num = normalizarNumVasija(url.searchParams.get('num'));
  const tipoPedido = txt(url.searchParams.get('tipo'));
  const lista = url.searchParams.get('lista') === '1';
  if (!num && !lista) return json(400, { error: 'falta_num' });

  const [idL, idB] = await Promise.all([identidad(req, env, ctx, 'lotes'), identidad(req, env, ctx, 'barriles')]);
  const verLotes = puedeLeer(idL), verBarriles = puedeLeer(idB);
  if (!verLotes && !verBarriles) {
    return json(403, { error: 'sin_permiso', detalles: ['Tu usuario no tiene acceso a Lotes ni a Barricas.'] });
  }

  // Para la pantalla "Imprimir QR": qué vasijas se pueden elegir (solo números).
  if (lista) {
    const tanques = verLotes
      ? filas((await leerDoc(env, 'lotes'))?.vasijas).filter((v) => v.activa !== false && txt(v.num))
          .map((v) => ({ num: normalizarNumVasija(v.num), tipo: txt(v.tipo), cap_real: numero(v.cap_real) }))
      : [];
    const barricas = verBarriles
      ? filas(obj((await leerDoc(env, 'barriles'))?.estado).inventario).map((f) => txt(f.num)).filter(Boolean)
      : [];
    return json(200, { tanques, barricas });
  }

  const hoy = hoyBodega(env.TZ_BODEGA);
  const datosLotes = verLotes ? await leerDoc(env, 'lotes') : null;

  // Tanque: está en el padrón o algún lote lo nombra. Si el número también es
  // una barrica, manda el tanque salvo que se pida tipo=barrica.
  let tanque = null as ReturnType<typeof tableroTanque> | null;
  if (datosLotes && tipoPedido !== 'barrica') {
    const t = tableroTanque(num, datosLotes, hoy);
    if (t.vasija.en_padron || t.lotes.length) tanque = t;
  }

  let docB: Obj | null = null;
  let filaB: Obj | null = null;
  if (verBarriles && (!tanque || tipoPedido === 'barrica')) {
    docB = obj((await leerDoc(env, 'barriles'))?.estado);
    filaB = filas(docB.inventario).find((f) => txt(f.num) === num) ?? null;
  }

  if (tanque && tipoPedido !== 'barrica') return json(200, tanque);
  if (filaB && docB) return json(200, tableroBarrica(num, filaB, docB, datosLotes, hoy));
  return json(404, { error: 'no_existe', detalles: [`No encontré la vasija ${num}.`] });
}
