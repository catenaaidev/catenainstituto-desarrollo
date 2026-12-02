// Orden de molienda: la precarga de Vendimia se hace por número de orden, con
// sus descargas (camiones). Varias descargas pueden ir al mismo destino
// (tacho): un destino vacío es "el mismo de arriba", como en el Excel. Al
// confirmar la distribución, cada destino distinto es un lote nuevo, y desde
// ahí el seguimiento de análisis es lote por lote.
import { identidad, puedeLeer, puedeEscribir } from '../auth';
import { json } from '../respuestas';
import { ahoraBodega } from '../prensas/validacion';
import { siguienteNumero, copiasDe, hoyBodega, normVasija } from './v6';

type Fila = Record<string, unknown>;
const r = (s: number, d: unknown) => { const x = json(s, d); x.headers.set('Cache-Control', 'private, no-store'); return x; };
const esObj = (v: unknown): v is Fila => !!v && typeof v === 'object' && !Array.isArray(v);
const txt = (v: unknown, max = 160) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
const parse = (s: unknown, d: unknown) => { try { return JSON.parse(String(s)); } catch { return d; } };

/** Columnas de una descarga (las mismas del Excel de la OT de molienda). */
export const CAMPOS_DESCARGA = ['camion', 'destino', 'parcela', 'pesada', 'kg', 'bins_racimo', 'bins_descobajado', 'estrujado', 'so2', 'observaciones'] as const;
export const CAMPOS_ORDEN = ['fecha', 'turno', 'variedad', 'id_texto', 'emitio', 'recibio'] as const;

export function limpiarDescargas(v: unknown): Fila[] {
  if (!Array.isArray(v)) return [];
  return v.filter(esObj).slice(0, 60).map(d => ({
    id: /^[0-9a-f-]{36}$/.test(txt(d.id, 40)) ? txt(d.id, 40) : crypto.randomUUID(),
    ...Object.fromEntries(CAMPOS_DESCARGA.map(k => [k, txt(d[k], k === 'observaciones' ? 500 : 80)])),
    so2_adicional: d.so2_adicional === true, ok: d.ok === true,
  })).filter(d => CAMPOS_DESCARGA.some(k => d[k as keyof typeof d]));
}

/**
 * Agrupa las descargas por destino. Destino vacío = el de la fila anterior.
 * El mismo tacho aunque aparezca más abajo es el mismo lote.
 */
export function agruparPorDestino(descargas: Fila[]): { grupos: { destino: string; descargas: Fila[] }[]; error?: string } {
  const grupos: { destino: string; clave: string; descargas: Fila[] }[] = [];
  let anterior = '';
  for (const [i, d] of descargas.entries()) {
    const destino = txt(d.destino, 80) || anterior;
    if (!destino) return { grupos: [], error: `La descarga ${i + 1} no tiene destino y no hay uno arriba para heredar.` };
    anterior = destino;
    const clave = normVasija(destino);
    let g = grupos.find(x => x.clave === clave);
    if (!g) grupos.push(g = { destino, clave, descargas: [] });
    g.descargas.push({ ...d, destino });
  }
  return { grupos: grupos.map(({ destino, descargas }) => ({ destino, descargas })) };
}

const salida = (f: Fila): Fila => {
  const datos = parse(f.datos, {});
  return { id: f.id, numero: f.numero, campania: f.campania, version: f.version, autor: f.autor, creado: f.creado, actualizado: f.actualizado,
    ...Object.fromEntries(CAMPOS_ORDEN.map(k => [k, datos[k] ?? ''])), descargas: Array.isArray(datos.descargas) ? datos.descargas : [], lotes: parse(f.lotes, []) };
};

export async function rutasMolienda(req: Request, env: Env, ctx: ExecutionContext, sub: string): Promise<Response | null> {
  const m = /^\/ordenes-molienda(?:\/([0-9a-f-]{36}))?(?:\/(generar-lotes))?$/.exec(sub);
  if (!m) return null;
  const [, oid, accion] = m;
  const id = await identidad(req, env, ctx, 'vendimia');
  if (!puedeLeer(id)) return r(403, { error: 'Tu usuario no tiene acceso a Vendimia.' });
  try {
    if (req.method === 'GET') {
      if (oid) {
        const f = await env.DB.prepare('SELECT * FROM vend_ordenes_molienda WHERE id=?').bind(oid).first<Fila>();
        return f ? r(200, salida(f)) : r(404, { error: 'No se encontró la orden de molienda.' });
      }
      const { results } = await env.DB.prepare('SELECT * FROM vend_ordenes_molienda ORDER BY campania DESC, creado DESC LIMIT 200').all<Fila>();
      return r(200, { ordenes: results.map(salida) });
    }
    if (req.method !== 'POST') return r(404, { error: 'ruta_no_encontrada' });
    if (!puedeEscribir(id)) return r(403, { error: 'Tu usuario puede consultar Vendimia, pero no cargar órdenes de molienda.' });
    if (req.headers.get('Origin') !== new URL(req.url).origin) return r(403, { error: 'origen_invalido' });
    const b = await req.json().catch(() => null);
    if (!esObj(b)) return r(400, { error: 'Datos inválidos.' });
    const autor = id!.email;

    if (accion === 'generar-lotes' && oid) {
      const f = await env.DB.prepare('SELECT * FROM vend_ordenes_molienda WHERE id=?').bind(oid).first<Fila>();
      if (!f) return r(404, { error: 'No se encontró la orden de molienda.' });
      if (Number(b.version) !== Number(f.version)) return r(409, { error: 'Otra persona modificó esta orden. Volvé a abrirla.' });
      const o = salida(f);
      if ((o.lotes as Fila[]).length) return r(409, { error: 'Los lotes de esta orden ya se generaron.' });
      const { grupos, error } = agruparPorDestino(o.descargas as Fila[]);
      if (error) return r(400, { error });
      if (!grupos.length) return r(400, { error: 'Cargá al menos una descarga con su destino.' });
      const anio = Number(o.campania) || Number(hoyBodega(env).slice(0, 4));
      for (let intento = 0; intento < 3; intento++) {
        let n = Number((await siguienteNumero(env, anio)).slice(2));
        const aa = String(anio).slice(-2), st: D1PreparedStatement[] = [], lotes: Fila[] = [];
        for (const g of grupos) {
          if (n > 999) return r(409, { error: `Se agotaron los correlativos de ${anio}.` });
          const lote = aa + String(n++).padStart(3, '0'), periodo = crypto.randomUUID();
          const nombre = [txt(o.id_texto) || txt(o.variedad) || 'Lote ' + lote, g.destino].join(' · ');
          const info = { variedad: txt(o.variedad), id_texto: txt(o.id_texto), precarga: { confirmada: false, creada: ahoraBodega(env.TZ_BODEGA) },
            orden_molienda: { id: o.id, numero: o.numero },
            recepcion_detalle: { ot: o.numero, turno: txt(o.turno), destinos: [{ vasija: g.destino }], descargas: g.descargas } };
          st.push(
            env.DB.prepare('INSERT INTO vend_periodos(id,nombre,anio,desde,autor) VALUES(?,?,?,?,?)').bind(periodo, `Lote ${lote} · ${periodo.slice(0, 8)}`, anio, hoyBodega(env), autor),
            env.DB.prepare("INSERT INTO vend_ingresos(periodo_id,lote,nombre_lote,variedad,vasija,recepcion,estado,autor,informacion_id) VALUES(?,?,?,?,?,?,'borrador',?,?)")
              .bind(periodo, lote, nombre, txt(o.variedad), g.destino, txt(o.fecha) || hoyBodega(env), autor, JSON.stringify(info)),
            env.DB.prepare('INSERT INTO vend_numeros(lote,periodo_id,autor) VALUES(?,?,?)').bind(lote, periodo, autor),
            env.DB.prepare("INSERT INTO vend_etapas(periodo_id,etapa,estado,autor) VALUES(?,'precarga','en_curso',?)").bind(periodo, autor),
            ...copiasDe(env, periodo, autor),
          );
          lotes.push({ lote, periodo_id: periodo, destino: g.destino, descargas: g.descargas.length });
        }
        // La orden se cierra en el mismo lote de escritura (todo o nada).
        st.unshift(env.DB.prepare("UPDATE vend_ordenes_molienda SET lotes=?, version=version+1, actualizado=datetime('now') WHERE id=? AND version=? AND lotes='[]'")
          .bind(JSON.stringify(lotes), oid, f.version));
        try { await env.DB.batch(st); }
        catch (e) { if (/UNIQUE/i.test(String(e))) continue; throw e; }
        const nuevo = await env.DB.prepare('SELECT * FROM vend_ordenes_molienda WHERE id=?').bind(oid).first<Fila>();
        return r(200, salida(nuevo!));
      }
      return r(409, { error: 'Otra persona tomó números de lote al mismo tiempo. Reintentá.' });
    }

    // Alta o edición (solo mientras no se generaron los lotes).
    const numero = txt(b.numero, 30), campania = Number(b.campania);
    if (!numero) return r(400, { error: 'Indicá el número de orden de molienda.' });
    if (!Number.isInteger(campania) || campania < 2000 || campania > 2099) return r(400, { error: 'Campaña inválida.' });
    const datos = { ...Object.fromEntries(CAMPOS_ORDEN.map(k => [k, txt(b[k], 120)])), descargas: limpiarDescargas(b.descargas) };
    const ag = agruparPorDestino(datos.descargas);
    if (ag.error) return r(400, { error: ag.error });
    try {
      if (!oid) {
        const nid = crypto.randomUUID();
        await env.DB.prepare('INSERT INTO vend_ordenes_molienda(id,numero,campania,datos,autor) VALUES(?,?,?,?,?)').bind(nid, numero, campania, JSON.stringify(datos), autor).run();
        return r(201, { id: nid, version: 1 });
      }
      const u = await env.DB.prepare("UPDATE vend_ordenes_molienda SET numero=?, campania=?, datos=?, version=version+1, actualizado=datetime('now') WHERE id=? AND version=? AND lotes='[]'")
        .bind(numero, campania, JSON.stringify(datos), oid, Number(b.version)).run();
      if (u.meta.changes !== 1) return r(409, { error: 'La orden cambió o ya generó sus lotes. Volvé a abrirla.' });
      return r(200, { id: oid, version: Number(b.version) + 1 });
    } catch (e) {
      if (/UNIQUE/i.test(String(e))) return r(409, { error: `Ya existe la orden de molienda ${numero} en ${campania}.` });
      throw e;
    }
  } catch (e) {
    console.error('molienda', e);
    return r(503, { error: 'No se pudo completar la operación. No se perdió nada: reintentá.' });
  }
}
