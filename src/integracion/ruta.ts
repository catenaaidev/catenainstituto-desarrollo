import { emailDelUsuario } from '../auth';
import { json } from '../respuestas';
import { seleccionarLote, seleccionarBarricas, avisosIdentidad, type Fila } from './ficha';
import { resumenOrdenes, type ResumenOrden } from '../ordenes/resumen';
import { resumenVendimia } from './vendimia-ordenes';
import { resumenOtras } from '../ordenes/otras';

/** Solo lectura; nunca crea copias de vino, saldos ni órdenes. Respeta rol por fuente. */
export async function rutaIntegracion(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'GET') return json(405, { error: 'solo_consulta' });
  const email = await emailDelUsuario(req, env);
  if (!email) return json(401, { error: 'sin_sesion' });
  const lote = new URL(req.url).searchParams.get('lote')?.trim() ?? '';
  if (!lote || lote.length > 80) return json(400, { error: 'Indicá el código exacto del lote.' });
  const { results } = await env.DB.prepare("SELECT modulo,rol FROM perfiles WHERE email=? AND rol IN ('lector','editor','admin')").bind(email).all<{ modulo: string; rol: string }>();
  const roles = Object.fromEntries((results ?? []).map(x => [x.modulo, x.rol]));
  const mods = (['lotes','prensas','barriles'] as const).filter(m => roles[m]);
  if (!mods.length && !roles.vendimia) return json(403, { error: 'sin_permiso' });
  try {
    const docs = new Map<string, Fila>();
    const versiones: Record<string, number | null> = {};
    // Una lectura de los documentos autorizados. No usar filas vacías como saldos cero.
    if (mods.length) {
      const { results: datos } = await env.DB.prepare(`SELECT modulo,version,json FROM documento WHERE modulo IN (${mods.map(() => '?').join(',')})`).bind(...mods).all<{ modulo: string; version: number; json: string }>();
      for (const m of mods) versiones[m] = null;
      for (const d of datos ?? []) { docs.set(d.modulo, JSON.parse(d.json)); versiones[d.modulo] = d.version; }
    }
    const lotes = docs.has('lotes') ? seleccionarLote(docs.get('lotes')!, lote) : null;
    const prensas = docs.has('prensas') ? seleccionarLote(docs.get('prensas')!, lote) : null;
    const barricas = docs.has('barriles') ? seleccionarBarricas(docs.get('barriles')!, lote) : null;
    const ordenes: ResumenOrden[] = [];
    for (const m of ['lotes','prensas'] as const) if (docs.has(m)) ordenes.push(...resumenOrdenes(m, docs.get(m)!));
    if (roles.lotes || roles.prensas) ordenes.push(...await resumenOtras(env));
    let vendimia = null;
    if (roles.vendimia) {
      const consultas = await env.DB.batch([
        env.DB.prepare('SELECT periodo_id,lote,variedad,vasija,recepcion,estado,version,informacion_id FROM vend_ingresos WHERE TRIM(lote)=?').bind(lote),
        env.DB.prepare('SELECT r.id,r.periodo_id,r.vasija,r.tipo,r.fecha_muestra,r.datos,r.version FROM vend_registros r JOIN vend_ingresos i ON i.periodo_id=r.periodo_id WHERE TRIM(i.lote)=? AND r.anulado=0').bind(lote),
        env.DB.prepare('SELECT m.id,m.periodo_id,m.ot_id,m.fecha,m.origen,m.destino,m.tipo,m.estado,m.cantidad,m.cantidad_real,m.unidad FROM vend_movs m JOIN vend_ingresos i ON i.periodo_id=m.periodo_id WHERE TRIM(i.lote)=?').bind(lote),
        env.DB.prepare('SELECT id,periodo_id,vasija,tipo,fecha,producto,cantidad,brix,temperatura FROM vend_hechos WHERE TRIM(lote)=?').bind(lote),
        env.DB.prepare('SELECT o.id,o.numero,o.tipo,o.estado,o.vasija,o.periodo_id,o.version,o.datos,o.ejecucion FROM vend_ot o JOIN vend_ingresos i ON i.periodo_id=o.periodo_id WHERE TRIM(i.lote)=?').bind(lote),
        env.DB.prepare('SELECT version,fuente FROM vend_criterios WHERE vigente=1 ORDER BY creado DESC LIMIT 1'),
      ]);
      const [ingresos, registros, movimientos, hechos, ordenesDetalle, criterios] = consultas.map(q => q.results as Fila[]);
      vendimia = { ingresos, registros, movimientos, hechos, ordenesDetalle, criterio: criterios[0] ?? null };
      ordenes.push(...await resumenVendimia(env));
    }
    const relacionadas = ordenes.filter(o => o.lotes.some(x => x.trim() === lote) || o.lote_corte.trim() === lote)
      .sort((a,b) => b.fecha.localeCompare(a.fecha) || b.numero.localeCompare(a.numero));
    const avisos = lotes && prensas ? avisosIdentidad(lotes.lotes, prensas.lotes) : [];
    for (const m of mods) if (!docs.has(m)) avisos.push(`No hay documento disponible de ${m}; no interpretar como stock cero.`);
    return json(200, { lote, roles, versiones, lotes, prensas, barricas, vendimia, ordenes: relacionadas, avisos });
  } catch(e) {
    console.error('integracion lote', e);
    return json(503, { error: 'No se pudo consultar la ficha completa. Reintentá; no se modificaron datos.' });
  }
}
