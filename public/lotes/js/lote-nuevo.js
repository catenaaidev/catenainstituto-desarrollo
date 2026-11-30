/* ===== Lotes CIW — lote nuevo, lote hijo y lotes fijados arriba =====
 * Modulo puro (sin DOM ni storage) para que se pueda testear en el runtime de
 * Workers. La parte de pantalla (el asistente y el boton Ordenar) vive en
 * vista-lotes.js. */
'use strict';

/* Mismo `num` que nucleo.js. No se importa de ahi porque nucleo.js toca el DOM
 * y este modulo tiene que poder cargarse en los tests. */
const num = v => { if (v===''||v==null) return null; const n=parseFloat(String(v).replace(',','.')); return isNaN(n)?null:n; };

/* Los campos del desglose de envases. Un lote hijo NO los hereda: arranca
 * vacio y se le carga su parte en el overlay de Envases. */
export const CAMPOS_ENVASE = ['cap50', 'cap200', 'cap225', 'cap500', 'vasija_grande'];

/* Los pasos del asistente de "Nuevo lote", en el orden en que se preguntan.
 * Solo el numero de lote es obligatorio: lo demas se puede completar despues
 * en la tabla. `sugerir` arma la lista de valores ya usados en otros lotes. */
export const PASOS = [
  { k: 'lote',                  label: 'Número de lote', obligatorio: true },
  { k: 'variedad',              label: 'Variedad',       sugerir: true },
  { k: 'distrito',              label: 'Distrito',       sugerir: true },
  { k: 'proyecto',              label: 'Proyecto',       sugerir: true },
  { k: 'organico_convencional', label: 'Orgánico / Convencional',
    opciones: ['', 'Orgánico', 'Convencional'] },
  /* Uva = arranca de cosecha. Vino = sale de un corte o de un traspaso de vino
   * ya hecho: el motor de etapas no le pide fecha de ingreso, kilos ni vasija
   * de FA, ni los hitos de la FA (ver esLoteDeVino en motores/etapas.ts). */
  { k: 'origen',                label: 'Origen: ¿sale de uva o de vino ya hecho (corte, traspaso)?',
    opciones: ['', 'Uva', 'Vino'] },
];

/* Copia exacta del padre, salvo el numero de lote (lo pone el usuario), los
 * litros (0 y nunca null: motor_etapas compara litros_actuales <= 0), los
 * envases y el origen, que siempre es Vino: el hijo sale del vino del padre.
 * Los campos que empiezan con _ son de la vista, no del lote. */
export function armarHijo(padre){
  const h = {};
  for (const [k, v] of Object.entries(padre)){
    if (k.startsWith('_')) continue;
    h[k] = (v && typeof v === 'object') ? JSON.parse(JSON.stringify(v)) : v;
  }
  h.lote = '';
  h.litros_actuales = 0;
  h.origen = 'Vino';
  for (const k of CAMPOS_ENVASE) h[k] = null;
  return h;
}

/* El numero de lote es obligatorio, numerico (la columna Lote es num) y no
 * puede repetirse. Los lotes viejos lo tienen guardado como numero o como
 * texto, por eso se compara por String. */
export function validarNumeroLote(texto, lotes){
  const t = String(texto ?? '').trim();
  if (!t) return { ok: false, error: 'Escribí el número de lote.' };
  const valor = num(t);
  if (valor === null) return { ok: false, error: 'El número de lote tiene que ser un número.' };
  if (lotes.some(l => String(l.lote ?? '') === String(valor)))
    return { ok: false, error: `El lote ${valor} ya existe.` };
  return { ok: true, valor };
}

/* El numero que se propone para un lote nuevo: los lotes son AANNN (26319 =
 * cosecha 2026, correlativo 319), asi que es el mayor del año + 1. Sin
 * ninguno del año, AA001. Se propone; el usuario lo puede cambiar. */
/* El año (añada) de un lote por su numero: 25315 -> 2025. Un numero que no
 * es de 5 cifras devuelve `defecto`. */
export function anioDeLote(lote, defecto){
  const t = String(lote ?? '').trim();
  return /^\d{5}$/.test(t) ? 2000 + Number(t.slice(0, 2)) : defecto;
}

export function siguienteLote(lotes, anio){
  const aa = String(anio).slice(-2);
  let max = 0;
  for (const l of lotes || []){
    const t = String((l && l.lote) ?? '').trim();
    if (/^\d{5}$/.test(t) && t.startsWith(aa)) max = Math.max(max, parseInt(t.slice(2), 10));
  }
  return aa + String(max + 1).padStart(3, '0');
}

/* Los fijos van arriba, del mas nuevo al mas viejo (`fijos` esta en orden de
 * creacion), y despues el resto en el orden que ya traian. Un fijo se muestra
 * aunque el filtro lo haya dejado afuera: un lote recien creado arranca en 0
 * litros y el filtro de Llenado lo esconderia justo cuando se lo esta
 * completando. */
export function ordenarConFijos(visibles, fijos){
  const set = new Set(fijos);
  return [...fijos].reverse().concat(visibles.filter(o => !set.has(o)));
}

/* El movimiento que deja registrado de donde salio un lote hijo. Tiene que ser
 * un traspaso EJECUTADO: el linaje (src/lotes/motores/linaje.ts, TIPOS_A_LOTE)
 * solo arma la arista padre→hijo con traspaso o renombre, y los pendientes no
 * cuentan. Mismo criterio que la OT de corte. Los litros quedan vacios: se
 * completan en la pestaña Movimientos. Misma forma que el ➕ de Movimientos. */
export function movimientoHijo(padre, hijo, usuario, hoy){
  return {
    id: 'mov-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    lote: String(padre.lote ?? ''), tipo: 'traspaso', fecha: hoy,
    vasija_origen: '', vasija_destino: '', litros: null,
    lote_destino: String(hijo.lote ?? ''), destino_externo: '',
    estado: 'ejecutado',
    ot: '', operario: '', comentario: 'Lote hijo creado desde la pestaña Lotes',
    cargado_por: usuario || '', cargado_el: hoy,
  };
}

/* Asistente completo: usa las mismas columnas editables de la grilla.
 * Copiar identificación no crea un linaje ni copia existencias. */
export function pasosLoteCompleto(columnas){
  const grupos = ['id', 'ferm', 'crianza'].map(banda => ({banda, campos: columnas.filter(c => c.banda === banda && !c.ro)}));
  grupos[2].campos.push(...CAMPOS_ENVASE.map(k => ({ k, label: k === 'vasija_grande' ? 'Vasija grande (litros)' : 'Cantidad de envases de ' + k.slice(3) + ' L', num:true, entero:k !== 'vasija_grande' })));
  return grupos;
}
export function copiarIdentificacion(vals, origen, columnas){
  const nuevo = {...vals};
  for (const c of columnas){
    if (c.banda === 'id' && !c.ro && !['lote','lote_sistema'].includes(c.k)) nuevo[c.k] = String(origen[c.k] ?? '');
  }
  return nuevo;
}
export function normalizarCamposLote(campos, vals){
  const datos = {};
  for (const c of campos){
    const t = String(vals[c.k] ?? '').trim();
    if (c.k === 'lote') continue;
    if (c.num){
      if (!t){ datos[c.k] = null; continue; }
      const n = Number(t.replace(',', '.'));
      if (!/^-?\d+(?:[.,]\d+)?$/.test(t) || !Number.isFinite(n) || n < 0 || (c.entero && !Number.isSafeInteger(n))) return {ok:false, error:c.label + ': ingresá un número válido no negativo.'};
      datos[c.k] = n;
    } else if (c.fecha){
      if (t && (!/^\d{4}-\d{2}-\d{2}$/.test(t) || !Number.isFinite(Date.parse(t)) || new Date(t).toISOString().slice(0,10) !== t)) return {ok:false,error:c.label + ': fecha inválida.'};
      datos[c.k] = t || null;
    } else if (c.sel && !c.sel.includes(t)) return {ok:false,error:c.label + ': seleccioná una opción válida.'};
    else datos[c.k] = t;
  }
  return {ok:true, datos};
}
