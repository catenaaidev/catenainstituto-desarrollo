/* ===== Lotes CIW — vista "Trazabilidad (linaje)" (solo lectura) =====
 *
 * Buscar un lote y ver de donde viene (padres, cortes), a donde fue (hijos,
 * divisiones, salidas) y sus trasiegos, con fechas y litros. Todo sale de
 * DATOS().movimientos con las reglas del motor de linaje (linaje-vista.js).
 * Hacer clic en un lote del arbol lo pone como lote buscado. */
'use strict';

import { $, esc, escA, DATOS, registrarVista, irALote } from './nucleo.js';
import { grafoLinaje, buscarLotes, linajeDe, arbolLinaje, contarArbol } from './linaje-vista.js';
import { fmtFecha } from './fechas.js';

let _lote = '';
const L = x => x == null || x === '' ? '—' : Number(x).toLocaleString('es-AR', { maximumFractionDigits: 1 }) + ' L';

const _arista = a => a ? ` <span class="note">${esc(fmtFecha(a.fecha))} · ${esc(L(a.litros))}${a.ot ? ' · OT ' + esc(a.ot) : ''}${a.tipo === 'renombre' ? ' · renombre' : ''}</span>` : '';

function _lista(n){
  if (!n.hijos.length) return '';
  return '<ul style="list-style:none;margin:2px 0 2px 16px;padding-left:10px;border-left:2px solid var(--line)">' +
    n.hijos.map(h => `<li><a href="#" data-lote="${escA(h.lote)}"><b>${esc(h.lote)}</b></a>${_arista(h.arista)}` +
      (h.repetido ? ' <span class="tag">ya aparece arriba</span>' : '') + (h.truncado ? ' <span class="tag">…sigue</span>' : '') +
      _lista(h) + '</li>').join('') + '</ul>';
}

function _detalle(g, lote){
  const f = linajeDe(g, lote);
  if (!f) return `<p class="note">El lote ${esc(lote)} no está en los datos.</p>`;
  const desc = arbolLinaje(g, lote, 'descendientes'), anc = arbolLinaje(g, lote, 'ancestros');
  const rotulo = (f.esCorte ? ' <span class="tag" title="Recibió vino de 2 o más lotes">corte / fusión</span>' : '') +
    (f.esDivision ? ' <span class="tag" title="Dio vino a 2 o más lotes">división</span>' : '');
  return `<h3 style="margin:8px 0">Lote ${esc(f.lote)}${rotulo} <a href="#" data-ficha="${escA(f.lote)}" class="note">ver ficha</a></h3>
  <div style="display:flex;flex-wrap:wrap;gap:24px;align-items:flex-start">
    <div><h4>Viene de (${contarArbol(anc)} lote${contarArbol(anc) === 1 ? '' : 's'} antes)</h4>
      ${anc.hijos.length ? _lista(anc) : '<p class="note">Sin padres: lote de origen.</p>'}</div>
    <div><h4>Fue a (${contarArbol(desc)} lote${contarArbol(desc) === 1 ? '' : 's'} después)</h4>
      ${desc.hijos.length ? _lista(desc) : '<p class="note">Sin hijos.</p>'}</div>
  </div>
  <h4>Trasiegos de este lote</h4>
  ${f.trasiegos.length ? `<div class="scroll"><table><thead><tr><th>Fecha</th><th>Desde</th><th>Hasta</th><th>Litros</th><th>OT</th></tr></thead><tbody>` +
    f.trasiegos.map(t => `<tr><td>${esc(fmtFecha(t.fecha))}</td><td>${esc(t.desde)}</td><td>${esc(t.hasta)}</td><td>${esc(L(t.litros))}</td><td>${esc(t.ot)}</td></tr>`).join('') +
    '</tbody></table></div>' : '<p class="note">Sin trasiegos ejecutados.</p>'}
  <h4>Salidas</h4>
  ${f.salidas.length ? f.salidas.map(s => `<div>${esc(s.destino || '—')} · ${esc(fmtFecha(s.fecha))} · ${esc(L(s.litros))}${s.ot ? ' · OT ' + esc(s.ot) : ''}</div>`).join('') : '<p class="note">Sin salidas.</p>'}`;
}

export function renderLinaje(){
  const sec = $('tab-linaje');
  if (!sec) return;
  const g = grafoLinaje(DATOS());
  sec.innerHTML = `<div class="toolbar"><strong>Trazabilidad (linaje)</strong></div>
  <div class="note" style="margin-bottom:8px">De dónde viene cada lote y a dónde fue: traspasos, cortes y divisiones ejecutados, con fechas y litros. Solo lectura; las OT pendientes no cuentan.</div>
  <form id="linBuscar" class="controls" style="gap:8px;margin-bottom:10px" autocomplete="off">
    <label>Lote <input class="txt" id="linLote" list="linLotes" value="${escA(_lote)}" placeholder="N° de lote" inputmode="numeric"></label>
    <datalist id="linLotes">${[...g.keys()].filter(Boolean).slice(0, 3000).map(l => `<option value="${escA(l)}">`).join('')}</datalist>
    <button class="btn primary" type="submit">Buscar</button>
  </form>
  <div id="linSug"></div><div id="linDet"></div>`;
  const ir = v => {
    const exacto = g.has(String(v).trim());
    if (exacto){ _lote = String(v).trim(); $('linSug').innerHTML = ''; pintar(); return; }
    const c = buscarLotes(g, v);
    $('linDet').innerHTML = '';
    $('linSug').innerHTML = !String(v).trim() ? '' : c.length
      ? '<p class="note">Coincidencias: ' + c.slice(0, 40).map(l => `<a href="#" data-lote="${escA(l)}">${esc(l)}</a>`).join(' · ') + (c.length > 40 ? ' …' : '') + '</p>'
      : `<p class="note">Ningún lote coincide con «${esc(v)}».</p>`;
    cablear();
  };
  const cablear = () => {
    sec.querySelectorAll('[data-lote]').forEach(a => a.onclick = e => { e.preventDefault(); $('linLote').value = a.dataset.lote; ir(a.dataset.lote); });
    sec.querySelectorAll('[data-ficha]').forEach(a => a.onclick = e => { e.preventDefault(); irALote(a.dataset.ficha); });
  };
  const pintar = () => { $('linDet').innerHTML = _detalle(g, _lote); cablear(); };
  $('linBuscar').addEventListener('submit', e => { e.preventDefault(); ir($('linLote').value); });
  if (_lote) pintar();
}

registrarVista('linaje', renderLinaje);
