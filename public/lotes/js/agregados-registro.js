/* ===== Lotes CIW — Registro central de agregados (puro, solo lectura) =====
 *
 * Una sola lista con TODO lo que se le agrego a un lote, leida de donde ya
 * vive (no se copia nada):
 *   - analisis[].agregados: los de las hojas de "Otros agregados" ejecutadas,
 *     los registrados a mano, los que se anotan con una OT (TH2 y otros del
 *     panel de correcciones de la OT) y los de la confirmacion de OT;
 *   - analisis[].correccion: las correcciones de SO2 registradas (de la
 *     calculadora, de una orden de correccion ejecutada o de una OT).
 * El ORIGEN se deduce del N° de OT que lleva el renglon, mirando a que
 * coleccion pertenece (hoja de agregados, orden de correccion, OT de
 * movimientos); sin OT conocida es un registro manual. */
'use strict';

import { esAgregadoAnulado, cantidadTexto } from './agregados.js';
import { esAnulada } from './so2-bitacora.js';

const _txt = v => String(v ?? '').trim();
const _k = v => _txt(v).toLowerCase();

export const ORIGENES = {
  hoja:       'Hoja de agregados',
  ot:         'OT (confirmación / corrección)',
  orden_corr: 'Corregir SO₂/TH2 (OT)',
  manual:     'Registro manual',
};

/** El origen (clave de ORIGENES) de un renglon con el N° de OT `n`. */
export function origenDe(datos, n, esSo2){
  const N = _txt(n);
  if (!N) return 'manual';
  const d = datos || {};
  if ((d.ordenes_hojas || []).some(h => h && h.tipo === 'agregados' && _txt(h.ot) === N)) return 'hoja';
  if ((d.ordenes_correccion || []).some(o => o && _txt(o.numero) === N)) return 'orden_corr';
  if ((d.ordenes_trabajo || []).some(o => o && _txt(o.ot) === N)) return 'ot';
  return esSo2 ? 'orden_corr' : 'manual';
}

/* La vasija del lote en esa OT (destino real o previsto), si se conoce. */
function _vasijaEnOT(datos, n, lote){
  const ot = (datos.ordenes_trabajo || []).find(o => o && _txt(o.ot) === _txt(n));
  if (!ot) return '';
  const l = (ot.lotes || []).find(x => _txt(x.lote) === _txt(lote));
  return _txt(l && (l.destino_real || l.destino)) || _txt(ot.destino);
}

/** Todas las filas, de la mas nueva a la mas vieja:
 *  { lote, fecha, producto, cantidad_texto, cantidad, unidad, ot, origen, origen_texto,
 *    vasija, quien, anulado, tipo: 'agregado'|'so2' } */
export function filasRegistroAgregados(datos){
  const d = datos || {};
  const out = [];
  for (const a of (d.analisis || [])){
    if (!a) continue;
    const lote = _txt(a.lote), fecha = _txt(a.fecha_analisis);
    for (const ag of (Array.isArray(a.agregados) ? a.agregados : [])){
      if (!ag || !_txt(ag.producto)) continue;
      const ot = _txt(ag.ot_n), origen = origenDe(d, ot, false);
      out.push({ tipo: 'agregado', lote, fecha, producto: _txt(ag.producto), cantidad: ag.cantidad ?? null,
        unidad: _txt(ag.unidad), cantidad_texto: cantidadTexto(ag), ot, origen, origen_texto: ORIGENES[origen],
        vasija: _txt(ag.vasija) || (ot ? _vasijaEnOT(d, ot, lote) : ''),
        quien: _txt(ag.registrado_por), anulado: esAgregadoAnulado(ag) });
    }
    const c = a.correccion;
    if (c && typeof c === 'object' && (c.mbk_a_agregar != null && c.mbk_a_agregar !== '')){
      const ot = _txt(c.ot_n), origen = origenDe(d, ot, true);
      const g = c.mbk_a_agregar, ml = c.ml_exactos;
      out.push({ tipo: 'so2', lote, fecha: _txt(c.fecha) || fecha, producto: 'Corrección SO₂ (MBK)', cantidad: g, unidad: 'g',
        cantidad_texto: String(g).replace('.', ',') + ' g' + (ml != null && ml !== '' ? ' · ' + String(ml).replace('.', ',') + ' mL' : ''),
        ot, origen, origen_texto: ORIGENES[origen],
        vasija: _txt(c.vasija) ? 'T ' + _txt(c.vasija) : (ot ? _vasijaEnOT(d, ot, lote) : ''),
        quien: _txt(c.registrado_por || c.por), anulado: esAnulada(c) });
    }
  }
  return out.sort((x, y) => y.fecha.localeCompare(x.fecha) || (parseFloat(x.lote) - parseFloat(y.lote)) || x.producto.localeCompare(y.producto));
}

/** Filtros: { lote, vasija, producto, desde, hasta, origen, verAnulados } (texto = contiene, sin mayusculas). */
export function filtrarRegistro(filas, f = {}){
  const lote = _k(f.lote), vas = _k(f.vasija), prod = _k(f.producto);
  return (filas || []).filter(r =>
    (f.verAnulados || !r.anulado) &&
    (!lote || _k(r.lote).includes(lote)) &&
    (!vas || _k(r.vasija).includes(vas)) &&
    (!prod || _k(r.producto).includes(prod)) &&
    (!f.origen || r.origen === f.origen) &&
    (!f.desde || (r.fecha && r.fecha >= f.desde)) &&
    (!f.hasta || (r.fecha && r.fecha <= f.hasta)));
}

/* Una celda de CSV: comillas dobles escapadas y, si empieza con = + - @, un
 * apostrofe delante para que Excel no la tome por formula. */
export function celdaCsv(v){
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** CSV (separador ";", el de Excel en español) con BOM para los acentos. */
export function csvRegistro(filas){
  const cab = ['Lote', 'Fecha', 'Producto', 'Cantidad', 'Unidad', 'OT', 'Origen', 'Vasija', 'Registró', 'Estado'];
  const lineas = [cab, ...(filas || []).map(r => [r.lote, r.fecha, r.producto, r.cantidad ?? '', r.unidad, r.ot, r.origen_texto,
    r.vasija, r.quien, r.anulado ? 'anulado' : 'vigente'])];
  return '﻿' + lineas.map(l => l.map(celdaCsv).join(';')).join('\r\n');
}
