/**
 * Una orden de trabajo EJECUTADA es historia: no se borra ni se le cambia lo
 * que la identifica (número, fecha, tipo, lotes, estado). Las pendientes sí se
 * editan y se eliminan (o anulan: el estado pasa a 'anulada').
 *
 * Se mira contra la copia persistida (`anterior`), nunca contra lo que dice el
 * cliente. Lo que no identifica a la orden (el estado del PDF, los textos
 * escritos sobre la hoja, el número tras una renumeración forzada por la
 * carpeta en OT de movimientos) no se compara, para no frenar flujos legítimos.
 *
 * Colecciones: `ordenes_trabajo` (OT de movimientos de Lotes, ejecutada según
 * esEjecutado), `ordenes_correccion` (SO₂/TH2) y `ordenes_hojas` (hojas de
 * papel de Lotes y de Prensas). Va después de chequear la versión (409), así
 * que una copia vieja nunca se toma por un borrado.
 */
import { esEjecutado } from './movimientos';
import type { Datos } from '../../prensas/validacion';

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const filas = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const txt = (v: unknown) => String(v ?? '').trim();
const canon = (x: unknown): string => {
  if (Array.isArray(x)) return '[' + x.map(canon).join(',') + ']';
  if (x && typeof x === 'object')
    return '{' + Object.entries(x as Obj).sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => JSON.stringify(k) + ':' + canon(v)).join(',') + '}';
  return JSON.stringify(x) ?? 'null';
};
const lotesDe = (o: Obj, conMov = false) =>
  canon(filas(o.lotes).map((l) => (conMov ? [txt(l.lote), txt(l.mov_id)] : txt(l.lote))).sort());

/** Quien pide la reversión de una ejecutada (solo un administrador del módulo). */
export interface OpcionesReversion { esAdmin?: boolean }

interface Coleccion {
  clave: 'ordenes_trabajo' | 'ordenes_correccion' | 'ordenes_hojas';
  nombre: string;
  ejecutada: (o: Obj) => boolean;
  numero: (o: Obj) => string;
  /** Lo que no puede cambiar en una ejecutada (además de existir). */
  firma: (o: Obj) => string;
  /** Lo que tiene que seguir igual al REVERTIR una ejecutada (sin el estado). */
  firmaRev: (o: Obj) => string;
  /** ¿Quedó como no ejecutada (pendiente)? */
  pendiente: (o: Obj) => boolean;
}

const MOTIVO_MIN = 5;
const reversionDe = (o: Obj): Obj | null => {
  const r = o.reversion;
  return r && typeof r === 'object' && !Array.isArray(r) ? (r as Obj) : null;
};
/**
 * Excepción (2026-11): un ADMINISTRADOR puede devolver una ejecutada a
 * pendiente si la orden trae `reversion: { motivo, autor, fecha }` NUEVA (distinta
 * de la que ya tenía) con un motivo de al menos ${MOTIVO_MIN} caracteres. Es el único cambio
 * permitido: número, fecha, tipo y lotes siguen intactos.
 */
function esReversionValida(c: Coleccion, vieja: Obj, ahora: Obj, op: OpcionesReversion): boolean {
  if (!op.esAdmin) return false;
  const r = reversionDe(ahora);
  if (!r || txt(r.motivo).length < MOTIVO_MIN) return false;
  const rv = reversionDe(vieja);
  if (rv && canon(rv) === canon(r)) return false;
  if (!c.pendiente(ahora)) return false;
  return c.firmaRev(vieja) === c.firmaRev(ahora);
}

const COLECCIONES: Coleccion[] = [
  {
    clave: 'ordenes_trabajo', nombre: 'La OT', ejecutada: esEjecutado, numero: (o) => txt(o.ot),
    // El N° puede cambiar (renumerar contra la carpeta); lo demás, no.
    firma: (o) => canon([txt(o.plantilla), txt(o.fecha), lotesDe(o, true), esEjecutado(o)]),
    firmaRev: (o) => canon([txt(o.plantilla), txt(o.fecha), lotesDe(o, true)]),
    pendiente: (o) => txt(o.estado) === 'pendiente',
  },
  {
    clave: 'ordenes_correccion', nombre: 'La orden de corrección', ejecutada: (o) => txt(o.estado) === 'ejecutada',
    numero: (o) => txt(o.numero),
    firma: (o) => canon([txt(o.estado), txt(o.numero), txt(o.fecha), lotesDe(o), o.ejecucion ?? null]),
    firmaRev: (o) => canon([txt(o.numero), txt(o.fecha), lotesDe(o)]),
    pendiente: (o) => txt(o.estado) === 'pendiente',
  },
  {
    clave: 'ordenes_hojas', nombre: 'La orden', ejecutada: (o) => txt(o.estado) === 'ejecutada',
    numero: (o) => txt(o.ot),
    firma: (o) => canon([txt(o.estado), txt(o.ot), txt(o.fecha), txt(o.tipo), lotesDe(o),
      txt(o.ejecutada_por), txt(o.ejecutada_el)]),
    firmaRev: (o) => canon([txt(o.ot), txt(o.fecha), txt(o.tipo), lotesDe(o)]),
    pendiente: (o) => txt(o.estado) === 'pendiente',
  },
];

/** Errores (en español) si el guardado borra o modifica una OT ya ejecutada. */
export function validarOrdenesEjecutadas(nuevo: Datos, anterior: Datos, op: OpcionesReversion = {}): string[] {
  const errores: string[] = [];
  for (const c of COLECCIONES) {
    const antiguas = filas(anterior[c.clave]);
    if (!antiguas.length) continue;
    const nuevas = new Map(filas(nuevo[c.clave]).map((o) => [txt(o.id), o] as const));
    for (const vieja of antiguas) {
      if (!txt(vieja.id) || !c.ejecutada(vieja)) continue;
      const num = c.numero(vieja) || txt(vieja.id);
      const ahora = nuevas.get(txt(vieja.id));
      if (!ahora) {
        errores.push(`${c.nombre} ${num} ya está ejecutada: no se puede eliminar.`);
      } else if (c.firma(vieja) !== c.firma(ahora) && !esReversionValida(c, vieja, ahora, op)) {
        errores.push(`${c.nombre} ${num} ya está ejecutada: no se puede modificar.`);
      }
    }
  }
  return [...new Set(errores)];
}

/** Las ejecutadas que este guardado revierte (ya validado): para el historial. */
export function reversionesAplicadas(nuevo: Datos, anterior: Datos): { orden: string; motivo: string }[] {
  const out: { orden: string; motivo: string }[] = [];
  for (const c of COLECCIONES) {
    const nuevas = new Map(filas(nuevo[c.clave]).map((o) => [txt(o.id), o] as const));
    for (const vieja of filas(anterior[c.clave])) {
      const ahora = nuevas.get(txt(vieja.id));
      if (!ahora || !txt(vieja.id) || !c.ejecutada(vieja) || c.ejecutada(ahora)) continue;
      out.push({ orden: c.numero(vieja) || txt(vieja.id), motivo: txt(reversionDe(ahora)?.motivo) });
    }
  }
  return out;
}

/** Sella la reversión con el email de la sesión y la hora del servidor (no se
 *  confía en lo que escribió el cliente). MUTA `nuevo`; devuelve cuántas selló. */
export function sellarReversiones(nuevo: Datos, anterior: Datos, email: string, ahora: string): number {
  let n = 0;
  for (const c of COLECCIONES) {
    const viejas = new Map(filas(anterior[c.clave]).map((o) => [txt(o.id), o] as const));
    for (const o of filas(nuevo[c.clave])) {
      const vieja = viejas.get(txt(o.id));
      const r = reversionDe(o);
      if (!vieja || !r || !c.ejecutada(vieja) || c.ejecutada(o)) continue;
      r.email = email;
      r.sellado = ahora;
      n++;
    }
  }
  return n;
}
