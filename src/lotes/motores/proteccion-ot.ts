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

interface Coleccion {
  clave: 'ordenes_trabajo' | 'ordenes_correccion' | 'ordenes_hojas';
  nombre: string;
  ejecutada: (o: Obj) => boolean;
  numero: (o: Obj) => string;
  /** Lo que no puede cambiar en una ejecutada (además de existir). */
  firma: (o: Obj) => string;
}

const COLECCIONES: Coleccion[] = [
  {
    clave: 'ordenes_trabajo', nombre: 'La OT', ejecutada: esEjecutado, numero: (o) => txt(o.ot),
    // El N° puede cambiar (renumerar contra la carpeta); lo demás, no.
    firma: (o) => canon([txt(o.plantilla), txt(o.fecha), lotesDe(o, true), esEjecutado(o)]),
  },
  {
    clave: 'ordenes_correccion', nombre: 'La orden de corrección', ejecutada: (o) => txt(o.estado) === 'ejecutada',
    numero: (o) => txt(o.numero),
    firma: (o) => canon([txt(o.estado), txt(o.numero), txt(o.fecha), lotesDe(o), o.ejecucion ?? null]),
  },
  {
    clave: 'ordenes_hojas', nombre: 'La orden', ejecutada: (o) => txt(o.estado) === 'ejecutada',
    numero: (o) => txt(o.ot),
    firma: (o) => canon([txt(o.estado), txt(o.ot), txt(o.fecha), txt(o.tipo), lotesDe(o),
      txt(o.ejecutada_por), txt(o.ejecutada_el)]),
  },
];

/** Errores (en español) si el guardado borra o modifica una OT ya ejecutada. */
export function validarOrdenesEjecutadas(nuevo: Datos, anterior: Datos): string[] {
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
      } else if (c.firma(vieja) !== c.firma(ahora)) {
        errores.push(`${c.nombre} ${num} ya está ejecutada: no se puede modificar.`);
      }
    }
  }
  return [...new Set(errores)];
}
