import type { ResumenOrden } from '../ordenes/resumen';

export interface OrdenVendimia {
  id: string; tipo: string; numero: string; estado: string; lote: string;
  vasija: string; periodo_id: string; emitio: string; fecha: string;
  demo: number; version: number;
}

/** Vista derivada, no se duplica la OT. Borradores y demos no son trabajo emitido. */
export function resumirVendimia(f: OrdenVendimia): ResumenOrden | null {
  if (f.demo || f.estado === 'borrador' || f.estado === 'aprobada') return null;
  const estado = f.estado === 'ejecutada' ? 'ejecutada' : f.estado === 'cancelada' ? 'anulada' :
    ['programada', 'emitida', 'en_ejecucion', 'parcial'].includes(f.estado) ? 'pendiente' : null;
  if (!estado) return null;
  return { modulo: 'vendimia', fuente: 'vend_ot', id: f.id, numero: f.numero, tipo: 'vendimia-' + f.tipo,
    fecha: f.fecha, estado, lotes: f.lote ? [f.lote] : [], lote_corte: '', emitio: f.emitio,
    periodo_id: f.periodo_id, vasija: f.vasija, estado_origen: f.estado, version_origen: f.version };
}

export async function resumenVendimia(env: Env): Promise<ResumenOrden[]> {
  const { results } = await env.DB.prepare(`SELECT o.id,o.tipo,o.numero,o.estado,i.lote,o.vasija,o.periodo_id,o.version,
    COALESCE(o.aprobada_por,o.autor) AS emitio,
    date(COALESCE(o.emitida_en,o.programada_para,o.creado),'-3 hours') AS fecha,
    CASE WHEN json_valid(i.informacion_id) THEN COALESCE(json_extract(i.informacion_id,'$.demo'),0) ELSE 1 END AS demo
    FROM vend_ot o JOIN vend_ingresos i ON i.periodo_id=o.periodo_id`).all<OrdenVendimia>();
  return (results ?? []).map(resumirVendimia).filter((x): x is ResumenOrden => x !== null);
}
