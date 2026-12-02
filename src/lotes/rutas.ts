/**
 * Endpoints del módulo Lotes.
 *
 * Responden igual que su servidor.py, con los ocho motores portados a
 * TypeScript en motores/. El cruce con el Mapa de Barriles ya no lee el .db de
 * otra máquina: los dos módulos viven en la misma base, así que es una consulta.
 */

import { identidad, puedeEscribir, puedeLeer, marcarSesion } from '../auth';
import { json } from '../respuestas';
import { validarDatos, SECCIONES_LOTES, ahoraBodega, type Datos } from '../prensas/validacion';
import { resumenCambios } from '../prensas/cambios';
import { datosDashboard, datosFicha, analisisConFlags, veredictosSueltos } from './vistas';
import { normalizarMapa, MapaNoDisponible } from './motores/mapa';
import { cruzar } from './motores/cruce';
import { armarOrden } from './motores/correccion';
import { validarOrdenesEjecutadas, reversionesAplicadas, sellarReversiones } from './motores/proteccion-ot';
import { validarTechoSo2, sellosExcepcionesSo2 } from './motores/techo-so2';
import { ETAPAS, etapasSugeridas } from './motores/etapas';
import { barrilesDeLotes, barrilesPorNum, escaneosDeOT, estadoOTEnLotes } from './motores/barriles-lote';
import { postOtBarricas, postOtBarricasDeshacer } from '../barriles/desde-ot';
import { leerAnios, enAnios, recortarPorAnios, anioDeLote } from './motores/anios';

const MODULO = 'lotes';
const HISTORIAL_MAX = 200;

async function leerDocumento(env: Env): Promise<Datos> {
  const fila = await env.DB.prepare('SELECT json FROM documento WHERE modulo = ?')
    .bind(MODULO)
    .first<{ json: string }>();
  if (!fila) return { meta: { version: 0 }, lotes: [], analisis: [], movimientos: [] };
  return JSON.parse(fila.json) as Datos;
}

/**
 * Escribe solo si la versión en la base sigue siendo la que se leyó.
 *
 * Antes era un ON CONFLICT DO UPDATE pelado, que escribe siempre: el chequeo de
 * versión del handler quedaba FUERA de la escritura, así que dos navegadores que
 * leían la misma versión antes de que cualquiera escribiera pasaban los dos el
 * chequeo y escribían los dos. El trabajo del primero desaparecía sin rastro.
 * Devuelve false si otro escribió en el medio; el llamador responde 409.
 *
 * Va todo en UNA sola sentencia a propósito. Ramificar según
 * `versionPrevia === 0` para distinguir "no hay fila" de "hay fila" es un
 * defecto: leerDocumento() devuelve versión 0 en los dos casos, y una fila
 * sembrada por scripts/importar.mjs en versión 0 dejaría la app devolviendo 409
 * en cada guardado, sin salida. Con el WHERE en el DO UPDATE: si la fila no
 * existe, entra por el INSERT; si existe con esa versión, se actualiza; si
 * existe con otra, no se toca nada y changes = 0.
 *
 * IMPORTANTE: la columna `version` tiene que quedar siempre igual a
 * $.meta.version del json, porque leerDocumento() saca la versión del json
 * parseado y el WHERE compara contra la columna. Si se desacoplan, el
 * compare-and-swap empieza a comparar contra el valor equivocado.
 */
export async function escribirDocumento(
  env: Env,
  d: Datos,
  email: string,
  versionPrevia: number,
): Promise<boolean> {
  const meta = (d.meta ?? {}) as Record<string, unknown>;
  const escritura = env.DB.prepare(
    `INSERT INTO documento (modulo, version, json, autor, guardado)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(modulo) DO UPDATE SET
       version = excluded.version, json = excluded.json,
       autor = excluded.autor, guardado = excluded.guardado
     WHERE documento.version = ?`,
  ).bind(
    MODULO,
    Number(meta.version ?? 0),
    JSON.stringify(d),
    String(meta.autor ?? ''),
    String(meta.actualizado ?? ''),
    versionPrevia,
  );

  // Desestructurar y no indexar con un número mágico: el batch incluye
  // marcarSesion, y si mañana se le agrega otra sentencia adelante, un índice
  // fijo leería el meta.changes equivocado y el freno quedaría en nada.
  const [, resEscritura] = await env.DB.batch([marcarSesion(env, email), escritura]);
  return (resEscritura.meta.changes ?? 0) > 0;
}

export async function rutasLotes(
  req: Request,
  env: Env,
  ctx: ExecutionContext,
  ruta: string,
): Promise<Response | null> {
  const id = await identidad(req, env, ctx, MODULO);

  if (!puedeLeer(id)) {
    return json(403, {
      error: 'sin_permiso',
      detalles: [
        `${id?.email ?? 'este usuario'} no tiene acceso a Lotes. Pedíselo a un administrador.`,
      ],
    });
  }

  // ---------- GET /version ----------
  // Lo pregunta cada pantalla abierta cada 15 s para ver en vivo lo que
  // guardan los demas (spec 2026-10-05, seccion 4). Lee solo las columnas, que
  // escribirDocumento() mantiene iguales a meta.version/autor/actualizado del
  // json en la misma sentencia: no se parsean los 3,9 MB del documento.
  if (ruta === '/version' && req.method === 'GET') {
    const fila = await env.DB.prepare(
      'SELECT version, autor, guardado FROM documento WHERE modulo = ?',
    )
      .bind(MODULO)
      .first<{ version: number; autor: string | null; guardado: string | null }>();
    return json(200, {
      version: fila?.version ?? 0,
      autor: fila?.autor ?? '',
      guardado: fila?.guardado ?? '',
    });
  }

  // ---------- GET /datos ----------
  if (ruta === '/datos' && req.method === 'GET') {
    return json(200, await leerDocumento(env));
  }

  // ---------- POST /datos ----------
  if (ruta === '/datos' && req.method === 'POST') {
    if (!puedeEscribir(id)) {
      return json(403, {
        error: 'validacion',
        detalles: ['tu usuario es de solo lectura en Lotes: no podés guardar cambios.'],
      });
    }

    const forzar = new URL(req.url).searchParams.get('forzar') === '1';

    let nuevo: Datos;
    try {
      nuevo = (await req.json()) as Datos;
    } catch {
      return json(400, { error: 'validacion', detalles: ['el guardado no es un objeto JSON válido'] });
    }
    // `null`, un número o una lista también son JSON válido, y reventaban más
    // abajo al leer nuevo.meta (error 1101).
    if (!nuevo || typeof nuevo !== 'object' || Array.isArray(nuevo)) {
      return json(400, { error: 'validacion', detalles: ['el guardado no es un objeto JSON válido'] });
    }

    const actual = await leerDocumento(env);

    // La versión va ANTES de validar (ver prensas/rutas.ts): uno viejo no tiene
    // lo de los demás y el freno lo tomaría por un borrado masivo.
    const va = Number((actual.meta as Record<string, unknown>)?.version ?? 0);
    const vc = Number((nuevo.meta as Record<string, unknown>)?.version ?? 0);
    if (vc !== va) return json(409, { error: 'conflicto', actual });

    // Las OT ejecutadas no se borran ni se modifican (las pendientes sí): ver proteccion-ot.ts.
    const errores = [...validarDatos(nuevo, actual, forzar, SECCIONES_LOTES), ...validarOrdenesEjecutadas(nuevo, actual, { esAdmin: id!.rol === 'admin' })];
    if (errores.length) return json(400, { error: 'validacion', detalles: errores });
    const erroresSo2 = validarTechoSo2(nuevo, actual, { rol: id!.rol, email: id!.email, ahora: new Date().toISOString() });
    if (erroresSo2.length) return json(400, { error: 'techo_so2', detalles: erroresSo2 });

    sellarReversiones(nuevo, actual, id!.email, new Date().toISOString());

    const meta = (nuevo.meta ??= {}) as Record<string, unknown>;
    meta.version = va + 1;
    meta.actualizado = ahoraBodega(env.TZ_BODEGA);
    const autor = String(meta.autor ?? '').trim().slice(0, 60) || id!.nombre || id!.email;
    meta.autor = autor;

    // El INSERT al historial y el snapshot van DESPUÉS de este chequeo: si la
    // escritura no ocurrió no hay nada que registrar, y un historial que miente
    // arruina la próxima investigación.
    if (!(await escribirDocumento(env, nuevo, id!.email, va))) {
      // Otro dispositivo ganó la carrera entre la lectura y la escritura.
      return json(409, { error: 'conflicto', actual: await leerDocumento(env) });
    }

    const { texto: textoBase, detalle } = resumenCambios(actual, nuevo);
    // Reversión de OT ejecutadas (solo admin, con motivo): queda en el historial.
    const revs = reversionesAplicadas(nuevo, actual);
    const texto = revs.length
      ? `[REVERSIÓN] ${revs.map((r) => `${r.orden} (${r.motivo})`).join('; ')}. ${textoBase}` : textoBase;
    if (revs.length) (detalle as Record<string, unknown>).reversiones = revs;
    await env.DB.prepare(
      `INSERT INTO historial (modulo, version, ts, autor, email, resumen, detalle, forzado)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        MODULO,
        Number(meta.version),
        String(meta.actualizado),
        autor,
        id!.email,
        forzar ? '[FORZADO] ' + texto : texto,
        JSON.stringify(detalle),
        forzar ? 1 : 0,
      )
      .run();

    /* Un guardado forzado es el que el freno de borrado masivo dejo pasar:
     * se respalda tambien el documento que pisa (la version anterior), que
     * es justo lo que se querria recuperar si el forzado fue un error. */
    ctx.waitUntil(
      (forzar ? snapshotLotes(env, actual, va, true) : Promise.resolve(true))
        .then(() => snapshotLotes(env, nuevo, Number(meta.version), forzar)),
    );

    return json(200, {
      ok: true,
      version: meta.version,
      actualizado: meta.actualizado,
      respaldo: null,
      reporte: null,
      excepciones_so2: sellosExcepcionesSo2(nuevo),
    });
  }

  // ---------- GET /historial ----------
  if (ruta === '/historial' && req.method === 'GET') {
    const { results } = await env.DB.prepare(
      `SELECT version, ts, autor, email, resumen, detalle, forzado
       FROM historial WHERE modulo = ? ORDER BY id DESC LIMIT ?`,
    )
      .bind(MODULO, HISTORIAL_MAX)
      .all<{
        version: number; ts: string; autor: string; email: string;
        resumen: string; detalle: string; forzado: number;
      }>();

    return json(200, {
      historial: (results ?? []).map((h) => ({
        version: h.version,
        ts: h.ts,
        autor: h.autor,
        email: h.email,
        resumen: h.resumen,
        detalle: h.detalle ? JSON.parse(h.detalle) : [],
        forzado: !!h.forzado,
      })),
    });
  }

  // ---------- GET /estado ----------
  if (ruta === '/estado' && req.method === 'GET') {
    const d = await leerDocumento(env);
    return json(200, {
      avisos: [],
      version: Number((d.meta as Record<string, unknown>)?.version ?? 0),
      host: 'cloudflare',
    });
  }

  // ---------- GET /info ----------
  if (ruta === '/info' && req.method === 'GET') {
    return json(200, { ips: [], port: 443, host: 'cloudflare' });
  }

  // ================= los que usan los motores =================

  const hoy = hoyBodega(env.TZ_BODEGA);

  // ?anios=2025,2026: el selector de años de la pantalla. Solo las rutas que
  // corren motores lo usan; sin el parámetro calculan con todo, como siempre.
  const anios = leerAnios(new URL(req.url).searchParams.get('anios'));

  // ---------- GET /dashboard ----------
  if (ruta === '/dashboard' && req.method === 'GET') {
    return json(200, datosDashboard(recortarPorAnios(await leerDocumento(env), anios), hoy));
  }

  // ---------- GET /analisis ----------
  if (ruta === '/analisis' && req.method === 'GET') {
    return json(200, analisisConFlags(await leerDocumento(env)));
  }

  // ---------- POST /analisis/veredictos ----------
  // Juzga filas sin guardar (las que se acaban de tipear): no escribe nada, por
  // eso alcanza con poder leer. Ver veredictosSueltos.
  if (ruta === '/analisis/veredictos' && req.method === 'POST') {
    const cuerpo = await req.json().catch(() => null);
    return json(200, veredictosSueltos(cuerpo));
  }

  // ---------- GET /ficha?lote=NNN[&etapa=X] ----------
  if (ruta === '/ficha' && req.method === 'GET') {
    const url = new URL(req.url);
    const lote = url.searchParams.get('lote');
    if (!lote) return json(400, { error: 'falta el parametro lote' });

    const etapa = url.searchParams.get('etapa');
    if (etapa && !(ETAPAS as readonly string[]).includes(etapa)) {
      return json(400, { error: `etapa invalida: ${etapa}` });
    }

    const ficha = datosFicha(await leerDocumento(env), lote, hoy, etapa);
    if (!ficha) return json(404, { error: `no existe el lote ${lote}` });
    return json(200, ficha);
  }

  // ---------- GET /cruce ----------
  // Antes leía el .db del Mapa de Barriles desde una carpeta de OneDrive.
  // Ahora los dos módulos comparten base: es una consulta.
  if (ruta === '/cruce' && req.method === 'GET') {
    try {
      const mapa = normalizarMapa(await leerMapaBarriles(env));
      const d = await leerDocumento(env);
      // Con la etapa sugerida: un lote que nadie confirmó en la bandeja de
      // etapas no se marca "sin envase" mientras todavía está fermentando.
      // Los lotes van recortados por año; las etapas sugeridas salen del
      // documento entero (el linaje cruza años). Un barril del Mapa con un lote
      // de un año apagado quedaría como huérfano: se lo saca de ahí también.
      const informe = cruzar(
        (recortarPorAnios(d, anios).lotes as Record<string, unknown>[]) ?? [],
        mapa,
        etapasSugeridas(d, hoy),
      );
      // Un huérfano de un año que ni aparece en el documento no es un huérfano
      // de un año apagado (no hay boton para apagarlo): si lo sacamos de aca
      // un Nebbiolo viejo (24xxx) desaparece del cruce para siempre.
      const aniosDelDoc = new Set(
        ((d.lotes as Record<string, unknown>[]) ?? [])
          .map((l) => anioDeLote((l as { lote?: unknown }).lote))
          .filter((a): a is number => a !== null),
      );
      informe.huerfanos = informe.huerfanos.filter((h) => {
        if (enAnios(h.lote, anios)) return true;
        const a = anioDeLote(h.lote);
        return a === null || !aniosDelDoc.has(a);
      });
      return json(200, informe);
    } catch (e) {
      if (e instanceof MapaNoDisponible) return json(503, { error: e.message });
      throw e;
    }
  }

  // ---------- GET /orden-correccion ----------
  if (ruta === '/orden-correccion' && req.method === 'GET') {
    try {
      const mapa = normalizarMapa(await leerMapaBarriles(env));
      return json(200, armarOrden(recortarPorAnios(await leerDocumento(env), anios), mapa, hoy));
    } catch (e) {
      if (e instanceof MapaNoDisponible) return json(503, { error: e.message });
      throw e;
    }
  }

  // ---------- GET /barriles?lotes=26217,26218  y/o  ?nums=2221713,451  y/o  ?ot=0957 ----------
  // Para las OT de trasiego y las barricas mermas. Solo lectura: el Mapa lo
  // escribe el escáner, nunca una OT. ot= trae los escaneos (vaciados y
  // llenados) que el escáner anotó con ese número de OT.
  if (ruta === '/barriles' && req.method === 'GET') {
    const qs = new URL(req.url).searchParams;
    const lista = (p: string) => (qs.get(p) ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const pedidos = lista('lotes');
    const nums = lista('nums');
    const ot = (qs.get('ot') ?? '').trim();
    if (!pedidos.length && !nums.length && !ot) return json(400, { error: 'falta el parámetro lotes, nums u ot' });
    try {
      const doc = await leerMapaBarriles(env);
      const estado = doc.estado ?? {};
      const r: Record<string, unknown> = { version: doc.version };
      if (pedidos.length) r.por_lote = barrilesDeLotes(estado, pedidos);
      if (nums.length) r.por_num = barrilesPorNum(estado, nums);
      if (ot) r.escaneos_ot = escaneosDeOT(estado, ot);
      return json(200, r);
    } catch (e) {
      if (e instanceof MapaNoDisponible) return json(503, { error: e.message });
      throw e;
    }
  }

  // ---------- GET /ot-estado?ot=957 ----------
  // Lo pregunta Barriles al guardar una orden escaneada: si la OT está pendiente
  // en Lotes, ofrece confirmarla ahí (es lo que mueve los litros entre vasijas).
  if (ruta === '/ot-estado' && req.method === 'GET') {
    const ot = (new URL(req.url).searchParams.get('ot') ?? '').trim();
    if (!ot) return json(400, { error: 'falta el parámetro ot' });
    return json(200, estadoOTEnLotes(await leerDocumento(env), ot));
  }

  // ---------- POST /ot-barricas/deshacer  { ot_n } ----------
  if (ruta === '/ot-barricas/deshacer' && req.method === 'POST') {
    if (!puedeEscribir(id)) return json(403, { error: 'sin_permiso', detalles: ['tu usuario es de solo lectura en Lotes.'] });
    return postOtBarricasDeshacer(req, env, ctx);
  }

  // ---------- POST /ot-barricas  { ot_n, cambios } ----------
  // Al confirmar una OT, el Inventario de barriles se actualiza en el mismo paso
  // (barricas llenadas/vaciadas/mermadas). Pide escritura en Lotes y en Barriles.
  if (ruta === '/ot-barricas' && req.method === 'POST') {
    if (!puedeEscribir(id)) {
      return json(403, { error: 'sin_permiso', detalles: ['tu usuario es de solo lectura en Lotes.'] });
    }
    return postOtBarricas(req, env, ctx);
  }

  return null;
}

/** Día de hoy en la bodega, en milisegundos UTC del día. */
export function hoyBodega(tz: string): number {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const v = (t: string) => partes.find((p) => p.type === t)!.value;
  return Date.parse(`${v('year')}-${v('month')}-${v('day')}T00:00:00Z`);
}

/**
 * Documento del Mapa de Barriles, para el cruce.
 *
 * Acá está el premio de haber unificado: el cruce dejó de depender de que la
 * PC del mapa estuviera encendida y de que OneDrive hubiera sincronizado su
 * backup. Es una fila de la misma base.
 */
async function leerMapaBarriles(env: Env): Promise<{ version: unknown; estado: Record<string, unknown> }> {
  const fila = await env.DB.prepare('SELECT json FROM documento WHERE modulo = ?')
    .bind('barriles')
    .first<{ json: string }>();
  if (!fila) {
    throw new MapaNoDisponible(
      'todavía no hay datos del Inventario de barricas en la plataforma. Importalo antes de cruzar.',
    );
  }
  return JSON.parse(fila.json);
}

/* Con autoguardado hay un guardado cada pocos segundos mientras alguien edita.
 * Un respaldo completo por guardado (3,9 MB) llenaria los 10 GB de R2 en dias:
 * se sube como maximo uno cada 5 minutos, y siempre uno de los forzados (los
 * que el freno de borrado masivo dejo pasar). El ultimo estado igual esta
 * siempre en D1, y el historial sigue anotando cada guardado. La hora del
 * ultimo respaldo vive en R2 para no necesitar una migracion de D1; dos
 * guardados casi juntos pueden subir dos respaldos, y no importa. */
export const RESPALDO_CADA_MS = 5 * 60 * 1000;
const MARCA_RESPALDO = 'lotes/_ultimo-respaldo';

export async function snapshotLotes(
  env: Env,
  d: Datos,
  version: number,
  forzado = false,
  ahora = Date.now(),
): Promise<boolean> {
  if (!forzado) {
    const marca = await env.RESPALDOS.get(MARCA_RESPALDO);
    const ultimo = marca ? Number(await marca.text()) : 0;
    if (Number.isFinite(ultimo) && ahora - ultimo < RESPALDO_CADA_MS) return false;
  }
  const fecha = new Date(ahora).toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const clave = `lotes/datos-v${String(version).padStart(5, '0')}-${fecha}.json`;
  await env.RESPALDOS.put(clave, JSON.stringify(d), {
    httpMetadata: { contentType: 'application/json' },
  });
  await env.RESPALDOS.put(MARCA_RESPALDO, String(ahora));
  return true;
}
