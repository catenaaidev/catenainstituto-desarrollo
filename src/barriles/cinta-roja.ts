/**
 * POST /barriles/api/cinta-roja  { num, motivo, quitar? }
 *
 * Marca o quita la cinta roja de UNA barrica del inventario, sin que el cliente
 * tenga que mandar el documento entero (como hace POST /estado). Sirve para que
 * un editor (no solo el programador) la ponga desde la ficha o escaneando varias
 * barricas seguidas ("Degustación").
 *
 * Compare-and-swap con reintento, igual que postOtBarricas: si otro escribió en
 * el medio se relee y se vuelve a aplicar. Deja una entrada en el historial.
 */
import { identidad, puedeEscribir } from '../auth';
import { json } from '../respuestas';
import { escribir, leer, snapshotBarriles, type Documento } from './rutas';

const txt = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

function fechaDe(ahora: number, tz = 'America/Argentina/Mendoza'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(ahora));
}

export async function postCintaRoja(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const origen = req.headers.get('Origin');
  if (origen && origen !== new URL(req.url).origin) return json(403, { error: 'origen_invalido' });

  const id = await identidad(req, env, ctx, 'barriles');
  if (!puedeEscribir(id)) {
    return json(403, { error: 'sin_permiso', detalles: ['tu usuario es de solo lectura en el Inventario de barricas.'] });
  }

  let pedido: { num?: unknown; motivo?: unknown; quitar?: unknown };
  try { pedido = (await req.json()) as typeof pedido; } catch { return json(400, { error: 'JSON invalido' }); }
  if (!pedido || typeof pedido !== 'object' || Array.isArray(pedido)) {
    return json(400, { error: 'validacion', detalles: ['el pedido tiene que ser un objeto'] });
  }
  const num = txt(pedido.num);
  const quitar = pedido.quitar === true;
  const motivo = txt(pedido.motivo).slice(0, 200);
  if (!num) return json(400, { error: 'validacion', detalles: ['falta num'] });
  if (!quitar && !motivo) return json(400, { error: 'validacion', detalles: ['la cinta roja necesita un motivo'] });

  const autor = id!.nombre ?? id!.email;
  for (let intento = 0; intento < 3; intento++) {
    const doc = await leer(env);
    if (!Array.isArray(doc.estado?.inventario)) {
      return json(409, { error: 'sin_inventario', detalles: ['todavía no hay inventario de barricas.'] });
    }
    const estado = structuredClone(doc.estado);
    const fila = (estado.inventario as unknown[]).find(
      (f): f is Record<string, unknown> => !!f && typeof f === 'object' && txt((f as Record<string, unknown>).num) === num,
    );
    if (!fila) return json(404, { error: 'no_existe', detalles: [`la barrica ${num} no está en el inventario.`] });

    const tenia = !!txt((fila.cinta_roja as { motivo?: unknown } | undefined)?.motivo);
    if (quitar) {
      if (!tenia) return json(200, { num, cinta_roja: null, sinCambio: true, version: doc.version });
      delete fila.cinta_roja;
    } else {
      fila.cinta_roja = { motivo, fecha: fechaDe(Date.now()), autor };
    }

    const nuevo: Documento = { version: doc.version + 1, estado };
    if (!(await escribir(env, nuevo, id!.email, doc.version))) continue;
    await env.DB.prepare(
      `INSERT INTO historial (modulo, version, ts, autor, email, resumen, detalle, forzado)
       VALUES (?, ?, datetime('now'), ?, ?, ?, ?, 0)`,
    ).bind(
      'barriles', nuevo.version, autor, id!.email,
      quitar ? `Cinta roja quitada: barrica ${num}` : `Cinta roja: barrica ${num} (${motivo})`,
      JSON.stringify({ num, quitar, motivo: quitar ? undefined : motivo }),
    ).run();
    ctx.waitUntil(snapshotBarriles(env, nuevo));
    return json(200, { num, cinta_roja: quitar ? null : fila.cinta_roja, version: nuevo.version });
  }
  return json(409, { error: 'conflicto', detalles: ['el inventario cambió varias veces seguidas: reintentá en unos segundos.'] });
}
