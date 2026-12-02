// Orden de molienda: la precarga de Vendimia se hace por número de orden, con
// sus descargas (camiones). Varias descargas pueden ir al mismo destino
// (tacho): un destino vacío es "el mismo de arriba", como en el Excel. Al
// confirmar la distribución, cada destino distinto es un lote nuevo, y desde
// ahí el seguimiento de análisis es lote por lote.
import { identidad, puedeLeer, puedeEscribir } from '../auth';
import { json } from '../respuestas';
import { ahoraBodega } from '../prensas/validacion';
import { siguienteNumero, copiasDe, hoyBodega, normVasija, leerLotes, escribirEnLotes, CAMPOS_ID } from './v6';

type Fila = Record<string, unknown>;
const r = (s: number, d: unknown) => { const x = json(s, d); x.headers.set('Cache-Control', 'private, no-store'); return x; };
const esObj = (v: unknown): v is Fila => !!v && typeof v === 'object' && !Array.isArray(v);
const txt = (v: unknown, max = 160) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
const parse = (s: unknown, d: unknown) => { try { return JSON.parse(String(s)); } catch { return d; } };

/** Columnas de una descarga (las mismas del Excel de la OT de molienda). */
export const CAMPOS_DESCARGA = ['camion', 'destino', 'lote', 'parcela', 'pesada', 'kg', 'bins_racimo', 'bins_descobajado', 'estrujado', 'so2', 'observaciones'] as const;
export const CAMPOS_ORDEN = CAMPOS_ID.filter(k => k !== 'lote_sistema');
export const TIPOS_FORMULARIO = ['flujo-tinto-v1', 'flujo-blanco-v1'];
/** Los valores del formulario oficial (celda -> valor) y los N.º de lote por fila de distribución. */
function limpiarFormulario(v: unknown): Fila {
  if (!esObj(v)) return {};
  return Object.fromEntries(Object.entries(v).filter(([k]) => /^[A-Z]{1,3}\d{1,3}$/.test(k)).slice(0, 400)
    .map(([k, x]) => [k, typeof x === 'boolean' ? x : txt(x, 500)]));
}
const limpiarLotesFila = (v: unknown) => (Array.isArray(v) ? v.slice(0, 30).map(x => txt(x, 5)) : []);
const OPCIONES: Record<string, string[]> = { organico_convencional: ['Orgánico', 'Convencional'], origen: ['Uva', 'Vino'] };

export function limpiarDescargas(v: unknown): Fila[] {
  if (!Array.isArray(v)) return [];
  return v.filter(esObj).slice(0, 60).map(d => ({
    id: /^[0-9a-f-]{36}$/.test(txt(d.id, 40)) ? txt(d.id, 40) : crypto.randomUUID(),
    ...Object.fromEntries(CAMPOS_DESCARGA.map(k => [k, txt(d[k], k === 'observaciones' ? 500 : 80)])),
    so2_adicional: d.so2_adicional === true, ok: d.ok === true,
  })).filter(d => CAMPOS_DESCARGA.some(k => d[k as keyof typeof d]));
}

/** El número de lote que eligió la persona para un destino (el primero que aparezca en sus descargas). */
export const loteDeGrupo = (g: { descargas: Fila[] }) => g.descargas.map(d => txt(d.lote, 20)).find(Boolean) ?? '';

/** AANNN: año de la campaña + correlativo (001 a 999). Devuelve el error o ''. */
export function errorLote(lote: string, campania: number): string {
  if (!/^\d{5}$/.test(lote)) return `El lote ${lote} tiene que tener cinco dígitos: año (2) + correlativo (3). Ej.: ${String(campania).slice(-2)}001.`;
  if (lote.slice(0, 2) !== String(campania).slice(-2)) return `El lote ${lote} no es de la campaña ${campania}: tiene que empezar con ${String(campania).slice(-2)}.`;
  if (lote.endsWith('000')) return `El lote ${lote}: el correlativo empieza en 001.`;
  return '';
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
    ...Object.fromEntries(CAMPOS_ORDEN.map(k => [k, datos[k] ?? ''])), tipo: datos.tipo ?? '', formulario: datos.formulario ?? {}, lotes_fila: datos.lotes_fila ?? [], descargas: Array.isArray(datos.descargas) ? datos.descargas : [], lotes: parse(f.lotes, []) };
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
        // Los lotes los escribe la persona (AANNN); el que queda vacío toma el próximo libre.
        const doc = await leerLotes(env);
        const elegidos = grupos.map(loteDeGrupo);
        for (const [i, l] of elegidos.entries()) {
          if (!l) continue;
          const err = errorLote(l, anio); if (err) return r(400, { error: err });
          if (elegidos.indexOf(l) !== i) return r(400, { error: `El lote ${l} está repetido en dos destinos de esta orden.` });
          if ((doc.lotes ?? []).some(x => txt(x.lote, 20) === l) || await env.DB.prepare('SELECT 1 FROM vend_numeros WHERE lote=? UNION SELECT 1 FROM vend_ingresos WHERE lote=?').bind(l, l).first())
            return r(409, { error: `El lote ${l} ya existe. Elegí otro número o dejalo vacío para usar el próximo libre.` });
        }
        let n = Number((await siguienteNumero(env, anio, doc)).slice(2));
        const aa = String(anio).slice(-2), st: D1PreparedStatement[] = [], lotes: Fila[] = [];
        for (const [gi, g] of grupos.entries()) {
          let lote = elegidos[gi];
          if (!lote) { while (elegidos.includes(aa + String(n).padStart(3, '0'))) n++; if (n > 999) return r(409, { error: `Se agotaron los correlativos de ${anio}.` }); lote = aa + String(n++).padStart(3, '0'); }
          const periodo = crypto.randomUUID();
          const nombre = [txt(o.id_texto) || txt(o.variedad) || 'Lote ' + lote, g.destino].join(' · ');
          const campos = Object.fromEntries(CAMPOS_ORDEN.map(k => [k, txt(o[k])]));
          const info = { ...campos, precarga: { confirmada: false, creada: ahoraBodega(env.TZ_BODEGA) },
            orden_molienda: { id: o.id, numero: o.numero },
            recepcion_detalle: { ot: o.numero, destinos: [{ vasija: g.destino }], descargas: g.descargas } };
          st.push(
            env.DB.prepare('INSERT INTO vend_periodos(id,nombre,anio,desde,autor) VALUES(?,?,?,?,?)').bind(periodo, `Lote ${lote} · ${periodo.slice(0, 8)}`, anio, hoyBodega(env), autor),
            env.DB.prepare("INSERT INTO vend_ingresos(periodo_id,lote,nombre_lote,variedad,vasija,recepcion,estado,autor,informacion_id) VALUES(?,?,?,?,?,?,'borrador',?,?)")
              .bind(periodo, lote, nombre, txt(o.variedad), g.destino, hoyBodega(env), autor, JSON.stringify(info)),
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
        // Igual que "Confirmar precarga": cada lote se da de alta en Lotes con la
        // Información ID de la orden (si la persona puede escribir en Lotes).
        const lid = await identidad(req, env, ctx, 'lotes');
        const campos = Object.fromEntries(CAMPOS_ORDEN.map(k => [k, txt(o[k])])) as Record<string, string>;
        const avisos: string[] = [];
        if (!puedeEscribir(lid)) avisos.push('Los lotes quedaron precargados en Vendimia; para darlos de alta en Lotes hace falta permiso de edición en Lotes.');
        else for (const l of lotes) {
          try {
            await escribirEnLotes(env, lid!, String(l.lote), campos);
            const ing = await env.DB.prepare('SELECT informacion_id FROM vend_ingresos WHERE periodo_id=?').bind(l.periodo_id).first<{ informacion_id: string }>();
            const info = parse(ing?.informacion_id, {});
            info.precarga = { ...info.precarga, confirmada: true, confirmo: autor, fecha: ahoraBodega(env.TZ_BODEGA) };
            await env.DB.batch([
              env.DB.prepare("UPDATE vend_ingresos SET informacion_id=?, estado='en_proceso', version=version+1, actualizado=datetime('now') WHERE periodo_id=?").bind(JSON.stringify(info), l.periodo_id),
              env.DB.prepare("INSERT INTO vend_etapas(periodo_id,etapa,estado,autor) VALUES(?,'precarga','hecha',?) ON CONFLICT(periodo_id,etapa) DO UPDATE SET estado='hecha',autor=excluded.autor,fecha=datetime('now')").bind(l.periodo_id, autor),
            ]);
          } catch (e) { console.error('alta en lotes', e); avisos.push(`El lote ${l.lote} quedó precargado pero no se pudo dar de alta en Lotes: confirmalo desde su ficha.`); }
        }
        const nuevo = await env.DB.prepare('SELECT * FROM vend_ordenes_molienda WHERE id=?').bind(oid).first<Fila>();
        return r(200, { ...salida(nuevo!), avisos });
      }
      return r(409, { error: 'Otra persona tomó números de lote al mismo tiempo. Reintentá.' });
    }

    // Alta o edición (solo mientras no se generaron los lotes).
    const numero = txt(b.numero, 30), campania = Number(b.campania);
    if (!numero) return r(400, { error: 'Indicá el número de orden de molienda.' });
    if (!Number.isInteger(campania) || campania < 2000 || campania > 2099) return r(400, { error: 'Campaña inválida.' });
    const datos: Fila = { ...Object.fromEntries(CAMPOS_ORDEN.map(k => [k, txt(b[k], 160)])), descargas: limpiarDescargas(b.descargas),
      tipo: TIPOS_FORMULARIO.includes(txt(b.tipo)) ? txt(b.tipo) : '', formulario: limpiarFormulario(b.formulario), lotes_fila: limpiarLotesFila(b.lotes_fila) };
    for (const [k, ops] of Object.entries(OPCIONES)) if (datos[k] && !ops.includes(String(datos[k]))) return r(400, { error: `${k === 'origen' ? 'ORIGEN' : 'ORGÁNICO / CONVENCIONAL'} admite ${ops.join(' o ')}.` });
    const ag = agruparPorDestino(datos.descargas as Fila[]);
    if (ag.error) return r(400, { error: ag.error });
    for (const g of ag.grupos) { const l = loteDeGrupo(g); const err = l ? errorLote(l, campania) : ''; if (err) return r(400, { error: err }); }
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
