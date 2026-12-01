/* ===== Lotes CIW — ayudas para tocar menos (modulo puro) =====
 * Sin DOM ni storage: se prueba en test/lotes-ux-clics.test.mjs.
 *  - buscarLotes / coincideLote: buscar un lote por numero, ID/nombre
 *    (id_texto), variedad o vasija actual.
 *  - etiquetaLote: "26217 · Malbec · en 201" para las listas de sugerencias.
 *  - loteValido: el lote tiene que existir (no se acepta texto libre).
 *  - filtrarConResaltados: un lote recien creado aparece en su lugar aunque el
 *    filtro lo dejara afuera (nace en 0 litros), sin quedar "fijo" arriba.
 *  - operarioInicial / litrosPrevistos: precargas de la confirmacion de una OT. */
'use strict';

const sinAcentos = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const txt = v => String(v ?? '').trim();

/* Lo que se busca de cada lote: numero, ID/nombre, variedad y vasija actual. */
const pajar = l => sinAcentos([l && l.lote, l && l.id_texto, l && l.variedad, l && l.vasija_actual].map(txt).join(' | '));

/** Todas las palabras escritas tienen que estar en alguno de los 4 campos. */
export function coincideLote(l, texto){
  const t = sinAcentos(texto);
  if (!t) return true;
  const p = pajar(l);
  return t.split(/\s+/).every(w => p.includes(w));
}

/** "26217 · Malbec · MB GUA 26 · en 201" (lo que falta se omite). */
export function etiquetaLote(l){
  const partes = [txt(l && l.lote)];
  if (txt(l && l.variedad)) partes.push(txt(l.variedad));
  if (txt(l && l.id_texto)) partes.push(txt(l.id_texto));
  if (txt(l && l.vasija_actual)) partes.push('en ' + txt(l.vasija_actual));
  return partes.filter(Boolean).join(' · ');
}

/** Sugerencias para `texto`: primero el numero exacto, luego los que EMPIEZAN
 *  igual, luego el resto. Sin texto no sugiere nada. */
export function buscarLotes(lotes, texto, max = 8){
  const t = sinAcentos(texto);
  if (!t) return [];
  const rango = l => {
    const n = sinAcentos(l.lote);
    if (n === t) return 0;
    if (n.startsWith(t)) return 1;
    if (sinAcentos(l.id_texto).startsWith(t) || sinAcentos(l.variedad).startsWith(t)) return 2;
    return 3;
  };
  return (lotes || []).filter(l => l && txt(l.lote) && coincideLote(l, texto))
    .map((l, i) => ({ l, i, r: rango(l) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .slice(0, max)
    .map(x => x.l);
}

/** El lote que existe con ese numero exacto, o null (nada de texto libre). */
export function loteValido(lotes, texto){
  const t = txt(texto);
  if (!t) return null;
  return (lotes || []).find(l => l && txt(l.lote) === t) || null;
}

/** Si lo escrito identifica UN solo lote (numero exacto o unica coincidencia),
 *  lo devuelve; si no, null. */
export function loteUnico(lotes, texto){
  const exacto = loteValido(lotes, texto);
  if (exacto) return exacto;
  const c = buscarLotes(lotes, texto, 2);
  return c.length === 1 ? c[0] : null;
}

/** Filas que pasan el filtro `pasa` MAS las resaltadas (en su orden de siempre). */
export function filtrarConResaltados(filas, esResaltado, pasa){
  return filas.filter(f => esResaltado(f) || pasa(f));
}

/** Quien confirma una OT: el usuario de la sesion (editable) salvo que no haya. */
export function operarioInicial(usuario){
  const u = txt(usuario);
  return u && u !== '—' && u !== '-' ? u : '';
}

/** Litros de una linea de la confirmacion: los de la unidad real si ya se
 *  cargaron; si no, los previstos por la OT. */
export function litrosPrevistos(real, previsto){
  const n = v => (v === '' || v == null || !Number.isFinite(Number(v))) ? null : Number(v);
  const r = n(real);
  return r !== null ? r : n(previsto);
}

/** El tanque destino escrito esta en el padron (activo) o se dejo vacio. */
export function destinoTanqueValido(padron, texto){
  const t = txt(texto);
  if (!t) return true;
  const n = t.replace(/\D/g, '') || t.toUpperCase().replace(/\s+/g, '');
  return (padron || []).some(v => v && v.activa !== false && (String(v.num).replace(/\D/g, '') || String(v.num).toUpperCase().replace(/\s+/g, '')) === n);
}

/** Litros iniciales de la linea de un tanque en la confirmacion: los reales si
 *  ya estan; si no, los previstos, pero SOLO si ese tanque no tiene tabla de
 *  cubicacion (con tabla lo que vale son los cm medidos, no un previsto). */
export function litrosInicialesTanque(padron, vasijaTexto, real, previsto){
  const r = litrosPrevistos(real, null);
  if (r !== null) return r;
  const n = String(vasijaTexto ?? '').replace(/\D/g, '') || String(vasijaTexto ?? '').toUpperCase().replace(/\s+/g, '');
  const v = n ? (padron || []).find(x => x && x.activa !== false && (String(x.num).replace(/\D/g, '') || String(x.num).toUpperCase().replace(/\s+/g, '')) === n) : null;
  if (v && v.tabla) return '';
  const p = litrosPrevistos(null, previsto);
  return p === null ? '' : p;
}
