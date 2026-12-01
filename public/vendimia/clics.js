// Vendimia: lógica pura de "menos clics" (sin DOM, se prueba con node --test).
// Todo lo que decide la pantalla pero no toca el documento vive acá.

export const OTRA = '__otra__';
const norm = v => String(v ?? '').trim().toLowerCase().replace(/\s+/g, '');

/** Vasijas elegibles: las del lote primero, después el padrón conocido, sin repetir (T 12 = t12). */
export function opcionesVasija(delLote = [], padron = [], {excluir = []} = {}) {
  const fuera = new Set(excluir.map(norm).filter(Boolean)), visto = new Set(fuera);
  const tomar = lista => {
    const out = [];
    for (const v of lista || []) { const t = String(v ?? '').trim(), n = norm(t); if (!n || visto.has(n)) continue; visto.add(n); out.push(t); }
    return out;
  };
  const lote = tomar(delLote), conocidas = tomar(padron);
  return {lote, padron: conocidas, hay: lote.length + conocidas.length > 0};
}

/** Valor final de un campo de vasija: la opción elegida o, con "Otra", el nombre escrito (explícito). */
export function resolverVasija(x, name, {requerida = true} = {}) {
  const v = String(x?.[name] ?? '').trim();
  if (v === OTRA) {
    const t = String(x?.[name + '__otra'] ?? '').trim();
    if (!t) throw new Error('Escribí el nombre de la vasija nueva o elegí una de la lista.');
    return t;
  }
  if (!v && requerida) throw new Error('Elegí la vasija.');
  return v;
}

/** Cuántas OT esperan al operario (las que se pueden ejecutar ya). */
export const contarPendientes = ordenes => (ordenes || []).filter(o => ['emitida', 'en_ejecucion', 'parcial'].includes(o.estado)).length;

// ---------- pestañas ----------
export const PESTANAS = [['resumen', 'Resumen'], ['ingreso', '1 · Ingreso y molienda'], ['analisis', '2 · Análisis iniciales'], ['aprobacion', '3 · Aprobación técnica'], ['correccion', '4 · Corrección pH'], ['confirmacion', '5 · Confirmación pH'], ['siembra', '6 · OT Siembra'], ['nutrientes', '7 · OT Nutrientes'], ['control', 'Control'], ['movimientos', 'Movimientos'], ['finfa', 'Evaluación fin FA'], ['descube', '11 · Desvine / descube'], ['ordenes', 'Todas las OT'], ['documentos', 'Documentos e historial']];
// De uso diario: siempre a la vista. El resto va bajo "Más etapas".
const FIJAS = ['resumen', 'control', 'movimientos', 'ordenes'];

/** Pestañas visibles y las agrupadas. La de la próxima acción y la abierta salen siempre a la vista. */
export function ordenPestanas({proxima = null, actual = 'resumen'} = {}) {
  const por = new Map(PESTANAS), visibles = [];
  const ver = k => { if (por.has(k) && !visibles.includes(k)) visibles.push(k); };
  ver('resumen'); if (proxima && proxima !== 'resumen') ver(proxima);
  for (const k of FIJAS) ver(k);
  ver(actual);
  // Orden estable: el natural del circuito, salvo que la próxima acción va justo después del Resumen.
  const natural = PESTANAS.map(([k]) => k);
  const resto = visibles.filter(k => k !== 'resumen' && k !== proxima).sort((a, b) => natural.indexOf(a) - natural.indexOf(b));
  const orden = ['resumen', ...(proxima && proxima !== 'resumen' && visibles.includes(proxima) ? [proxima] : []), ...resto];
  const mas = PESTANAS.map(([k]) => k).filter(k => !orden.includes(k));
  return {visibles: orden.map(k => [k, por.get(k)]), mas: mas.map(k => [k, por.get(k)])};
}

// ---------- "Recibió" recordado por usuario ----------
const claveRecibio = email => 'ciw-vendimia-recibio:' + String(email || '').toLowerCase();
export function leerRecibio(email, almacen = globalThis.localStorage) { try { return String(almacen?.getItem(claveRecibio(email)) ?? ''); } catch { return ''; } }
export function recordarRecibio(email, valor, almacen = globalThis.localStorage) { try { const v = String(valor ?? '').trim(); if (v) almacen?.setItem(claveRecibio(email), v.slice(0, 120)); } catch { /* sin almacenamiento: no se recuerda */ } }

// ---------- corrección de un registro ----------
const esNumero = v => typeof v === 'number';
/** Datos corregibles: los escalares del registro (sin objetos ni marcas internas). */
export function datosCorregibles(d = {}) {
  return Object.entries(d).filter(([k, v]) => v === null || ['string', 'number', 'boolean'].includes(typeof v)).map(([k, v]) => ({clave: k, actual: v === null || v === undefined || v === '' ? '' : String(v)}));
}
/** Valida el diálogo de corrección y devuelve lo que se manda al servidor. */
export function armarCorreccion(d, {clave, valor, motivo}) {
  if (!clave || !(clave in d)) throw new Error('Elegí el dato que querés corregir.');
  if (!String(motivo ?? '').trim()) throw new Error('Indicá el motivo de la corrección: queda registrado.');
  let nuevo = String(valor ?? '').trim();
  if (esNumero(d[clave])) {
    const n = Number(nuevo.replace(',', '.'));
    if (nuevo === '' || !Number.isFinite(n)) throw new Error('El nuevo valor de ' + clave.replace(/_/g, ' ') + ' tiene que ser un número.');
    nuevo = n;
  }
  if (String(d[clave] ?? '') === String(nuevo)) throw new Error('El valor nuevo es igual al actual.');
  return {datos: {[clave]: nuevo}, motivo: String(motivo).trim()};
}

// ---------- fecha y hora ----------
/** ISO UTC o 'AAAA-MM-DD HH:MM:SS' (SQLite, UTC) → valor de <input type=datetime-local> en hora de Mendoza. */
export function aDatetimeLocal(x) {
  if (!x) return '';
  const s = String(x), t = Date.parse(/^\d{4}-\d{2}-\d{2} \d/.test(s) ? s.replace(' ', 'T') + 'Z' : s);
  return Number.isNaN(t) ? '' : new Date(t - 3 * 3600000).toISOString().slice(0, 16);
}
export function armarCorreccionHora({fecha, motivo}) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(fecha || ''))) throw new Error('Elegí la nueva fecha y hora real.');
  if (!String(motivo ?? '').trim()) throw new Error('Indicá el motivo: queda registrado.');
  return {fecha_real: fecha, motivo: String(motivo).trim()};
}
export const motivoObligatorio = (motivo, que = 'la acción') => { const m = String(motivo ?? '').trim(); if (!m) throw new Error('Indicá el motivo de ' + que + ': queda registrado.'); return m; };

/** El diálogo de fin de FA devuelve el botón tocado; solo "terminó" y "no terminó" avanzan. */
export function resultadoFinFA(boton) { return boton === 'termina' || boton === 'no_termina' ? boton : null; }

/** Motivo sugerido cuando el pH está en verde y el técnico no corrige (editable en pantalla). */
export const motivoPhVerde = texto => 'pH dentro del criterio' + (texto ? ' (' + String(texto).replace(/^pH\s*/i, 'pH ') + ')' : '') + ': no requiere corrección.';
