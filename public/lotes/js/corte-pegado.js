/* ===== Lotes CIW — pegar el Excel de un corte =====
 *
 * Lee filas copiadas de Excel (separadas por tab, ; o ,) con o sin fila de
 * encabezado y las valida contra los lotes y el padron de vasijas. Modulo puro
 * (sin DOM): la pantalla del Corte (vista-ot-corte.js) muestra el resultado y
 * carga los componentes. */
'use strict';

import { buscarVasija } from './vasijas-padron.js';

const sinTilde = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

function separador(lineas){
  if (lineas.some(l => l.includes('\t'))) return '\t';
  if (lineas.some(l => l.includes(';'))) return ';';
  return ',';
}

/* "1.500,5" -> 1500.5; "1500,5" -> 1500.5; "1500.5" -> 1500.5. NaN si no es numero. */
export function numeroPegado(txt){
  let s = String(txt ?? '').trim().replace(/\s+/g, '').replace(/l(itros?|ts?)?$/i, '');
  if (!s || !/^[+-]?[\d.,]+$/.test(s)) return NaN;
  const c = s.lastIndexOf(','), p = s.lastIndexOf('.');
  if (c >= 0 && p >= 0) s = c > p ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (c >= 0) s = s.replace(',', '.');
  // Excel en español copia 1500 L con separador de miles como "1.500": solo
  // puntos en grupos de tres = miles, no decimal (si no, un corte de 1.500 L
  // quedaría de 1,5 L). Un decimal con punto ("1.5", "12.75") sigue igual.
  else if (p >= 0 && /^[+-]?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return Number(s);
}

const COLUMNAS = [
  ['lote', /^lotes?$|^n(ro|°|o)?\.? ?(de )?lote$/],
  ['litros', /^(litros?|lts?|l|volumen|cantidad)$/],
  ['vasija', /^(vasija|tanque|tq|vasija origen|tanque origen)$/],
];
function mapaEncabezado(celdas){
  const mapa = {};
  celdas.forEach((c, i) => {
    const t = sinTilde(c);
    for (const [k, re] of COLUMNAS) if (mapa[k] === undefined && re.test(t)) { mapa[k] = i; break; }
  });
  return mapa;
}

/* parsearCorte(texto, lotes, padron) -> { filas, errores, total }
 *  filas:   una por fila de datos { n, lote, litros, vasija, ok, error }
 *           (n = numero de fila del texto pegado, empezando en 1)
 *  errores: textos "Fila N: ..." de las filas con problema (y de la cabecera)
 *  total:   suma de litros de las filas ok */
export function parsearCorte(texto, lotes, padron){
  const lineas = String(texto ?? '').split(/\r?\n/);
  const con = lineas.filter(l => l.trim() !== '');
  const sep = separador(con);
  const filas = [], errores = [];
  let mapa = null;
  const vistos = new Set();
  lineas.forEach((linea, idx) => {
    if (!linea.trim()) return;
    const celdas = linea.split(sep).map(c => c.trim());
    if (celdas.every(c => c === '')) return;
    const n = idx + 1;
    if (!mapa){
      const m = mapaEncabezado(celdas);
      if (m.lote !== undefined || m.litros !== undefined){
        if (m.lote === undefined || m.litros === undefined){
          errores.push('Encabezado: falta la columna ' + (m.lote === undefined ? 'lote' : 'litros') + '.');
          mapa = {};
          return;
        }
        mapa = m;
        return;
      }
      mapa = { lote: 0, litros: 1, vasija: 2 };
    }
    if (mapa.lote === undefined || mapa.litros === undefined) return;
    if (/^total(es)?\b/.test(sinTilde(celdas[0]))) return;
    const lote = String(celdas[mapa.lote] ?? '').trim();
    const crudoL = String(celdas[mapa.litros] ?? '').trim();
    const vasija = mapa.vasija !== undefined ? String(celdas[mapa.vasija] ?? '').trim() : '';
    const fila = { n, lote, litros: NaN, vasija, ok: false, error: '' };
    const mal = msg => { fila.error = msg; errores.push('Fila ' + n + ': ' + msg); filas.push(fila); };
    if (!lote) return mal('falta el lote.');
    const ficha = (lotes || []).find(l => String(l.lote) === lote);
    if (!ficha) return mal('el lote ' + lote + ' no existe.');
    if (vistos.has(lote)) return mal('el lote ' + lote + ' está repetido.');
    const litros = numeroPegado(crudoL);
    if (!(litros > 0)) return mal(crudoL ? 'litros inválidos («' + crudoL + '»).' : 'faltan los litros.');
    // Disponible = litros_actuales de la ficha (como ⎘ Hijo); sin dato (o 0), solo litros > 0.
    const disp = ficha.litros_actuales === null || ficha.litros_actuales === '' ? NaN : Number(ficha.litros_actuales);
    if (disp > 0 && litros > disp) return mal('pide ' + litros + ' L y el lote ' + lote + ' tiene ' + disp + ' L disponibles.');
    if (vasija){
      const v = buscarVasija(padron, vasija);
      if (!v) return mal('la vasija «' + vasija + '» no está en el padrón.');
      fila.vasija = String(v.num);
    }
    fila.litros = litros;
    fila.ok = true;
    vistos.add(lote);
    filas.push(fila);
  });
  const total = filas.filter(f => f.ok).reduce((s, f) => s + f.litros, 0);
  return { filas, errores, total };
}
