/* ===== Lotes CIW — vista "Registro de agregados" (solo lectura) =====
 *
 * Todo lo agregado a los lotes en una sola lista, con filtros y CSV. No guarda
 * nada ni duplica datos: lee de DATOS() (agregados-registro.js). Anular un
 * renglon se sigue haciendo en Correcciones. */
'use strict';

import { $, esc, escA, DATOS, registrarVista, irALote } from './nucleo.js';
import { filasRegistroAgregados, filtrarRegistro, csvRegistro, ORIGENES } from './agregados-registro.js';
import { descargar } from './hoja-pdf.js';
import { fmtFecha, hoyLocalISO } from './fechas.js';

let _f = { lote: '', vasija: '', producto: '', desde: '', hasta: '', origen: '', verAnulados: false };

function _tabla(cont){
  const todas = filasRegistroAgregados(DATOS());
  const filas = filtrarRegistro(todas, _f);
  cont.innerHTML = filas.length
    ? `<div class="scroll tall"><table><thead><tr><th>Fecha</th><th>Lote</th><th>Producto</th><th>Cantidad</th><th>Vasija</th><th>OT</th><th>Origen</th><th>Registró</th><th>Estado</th></tr></thead><tbody>` +
      filas.slice(0, 1500).map(r => `<tr${r.anulado ? ' style="opacity:.55;text-decoration:line-through"' : ''}>` +
        `<td>${esc(fmtFecha(r.fecha))}</td><td><a href="#" data-lote="${escA(r.lote)}">${esc(r.lote)}</a></td>` +
        `<td>${esc(r.producto)}</td><td>${esc(r.cantidad_texto)}</td><td>${esc(r.vasija)}</td><td>${esc(r.ot)}</td>` +
        `<td>${esc(r.origen_texto)}</td><td>${esc(r.quien)}</td><td>${r.anulado ? 'anulado' : 'vigente'}</td></tr>`).join('') +
      '</tbody></table></div>' + (filas.length > 1500 ? `<p class="note">Se muestran los primeros 1.500 de ${filas.length}: filtrá para ver el resto (el CSV baja todos).</p>` : '')
    : '<p class="note">No hay agregados con estos filtros.</p>';
  $('regAgResumen').textContent = filas.length + ' de ' + todas.length + ' registros';
  cont.querySelectorAll('[data-lote]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); irALote(a.dataset.lote); }));
  return filas;
}

export function renderRegistroAgregados(){
  const sec = $('tab-registro-agregados');
  if (!sec) return;
  sec.innerHTML = `<div class="toolbar"><strong>Registro de agregados</strong>
    <span class="note" id="regAgResumen"></span>
    <button class="btn" id="regAgCsv" title="Baja en CSV lo que se ve con los filtros de ahora">⬇ CSV</button></div>
  <div class="note" style="margin-bottom:8px">Todo lo agregado a los lotes (hojas de agregados, confirmación de OT, correcciones de SO₂ y TH₂, registros manuales), leído de donde ya está guardado. Solo lectura: para anular un renglón, ir a Correcciones.</div>
  <div class="controls" style="flex-wrap:wrap;gap:8px;margin-bottom:10px">
    <label>Lote <input class="txt" data-f="lote" value="${escA(_f.lote)}" style="width:90px"></label>
    <label>Vasija <input class="txt" data-f="vasija" value="${escA(_f.vasija)}" style="width:90px"></label>
    <label>Producto <input class="txt" data-f="producto" value="${escA(_f.producto)}" style="width:130px"></label>
    <label>Desde <input class="txt" type="date" data-f="desde" value="${escA(_f.desde)}"></label>
    <label>Hasta <input class="txt" type="date" data-f="hasta" value="${escA(_f.hasta)}"></label>
    <label>Origen <select data-f="origen"><option value="">Todos</option>${Object.entries(ORIGENES).map(([k, v]) =>
      `<option value="${escA(k)}"${_f.origen === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
    <label><input type="checkbox" data-f="verAnulados"${_f.verAnulados ? ' checked' : ''}> Ver anulados</label>
    <button class="btn" id="regAgLimpiar">Limpiar</button>
  </div>
  <div id="regAgTabla"></div>`;
  let filas = _tabla($('regAgTabla'));
  sec.querySelectorAll('[data-f]').forEach(el => {
    const ev = el.type === 'checkbox' || el.tagName === 'SELECT' || el.type === 'date' ? 'change' : 'input';
    el.addEventListener(ev, () => {
      _f[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value;
      filas = _tabla($('regAgTabla'));
    });
  });
  $('regAgLimpiar').addEventListener('click', () => {
    _f = { lote: '', vasija: '', producto: '', desde: '', hasta: '', origen: '', verAnulados: false };
    renderRegistroAgregados();
  });
  $('regAgCsv').addEventListener('click', () => {
    const csv = csvRegistro(filtrarRegistro(filasRegistroAgregados(DATOS()), _f));
    descargar(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'registro-agregados-' + hoyLocalISO() + '.csv');
  });
}

registrarVista('registro-agregados', renderRegistroAgregados);
