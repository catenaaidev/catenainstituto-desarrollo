/* ===== Lotes CIW — Configuracion -> Vasijas fijas =====
 * El padron vivo es DATOS().vasijas. Nunca se borra una vasija: se da de baja
 * (activa: false), porque las OT viejas la nombran. */
'use strict';

import { $, esc, escA, DATOS, markDirty } from './nucleo.js';
import { PADRON_INICIAL, normalizarNumVasija } from './vasijas-padron.js';
import { abrirFiltroColumna, compararColumna } from '../../shared/filtros-tablas.js?v=4';
import { TABLAS_CUBICACION } from './cubicacion-tablas.js';

const OPCIONES_TABLA = [['', 'sin tabla'], ...Object.entries(TABLAS_CUBICACION).map(([k, t]) => [k, t.nombre])];

const filtrosVas=new Map();let ordenVas=null;
const CAMPOS_VAS=['num','tipo','cap_real','tabla','activa'];
const valorVas=(v,k)=>k==='activa'?(v.activa===false?'Baja':'Activa'):k==='tabla'?(TABLAS_CUBICACION[v.tabla]?.nombre||''):String(v[k]??'').trim();
export function renderVasijas(cont){
  if (!cont) return;
  if (!Array.isArray(DATOS().vasijas)) DATOS().vasijas = [];
  const vs = DATOS().vasijas;
  if (!vs.length){
    cont.innerHTML = `<button class="btn primary" id="vasInicial">⬇ Cargar padrón inicial (${PADRON_INICIAL.length} vasijas)</button>`;
    $('vasInicial').addEventListener('click', () => {
      DATOS().vasijas = PADRON_INICIAL.map(v => ({ ...v }));
      markDirty(); renderVasijas(cont);
    });
    return;
  }
  const sel = (i, val) => `<select class="cell" data-i="${i}" data-f="tabla">` + OPCIONES_TABLA.map(([k, n]) =>
    `<option value="${escA(k)}"${(val || '') === k ? ' selected' : ''}>${esc(n)}</option>`).join('') + '</select>';
  const visibles=vs.map((v,i)=>({v,i})).filter(({v})=>[...filtrosVas].every(([k,set])=>set.has(valorVas(v,k))));
  if(ordenVas)visibles.sort((a,b)=>compararColumna(valorVas(a.v,ordenVas.k),valorVas(b.v,ordenVas.k),ordenVas.dir));
  const filas = visibles.map(({v,i}) => `<tr${v.activa === false ? ' style="opacity:.5"' : ''}>
    <td><input class="cell" data-i="${i}" data-f="num" value="${escA(v.num)}"></td>
    <td><input class="cell" data-i="${i}" data-f="tipo" value="${escA(v.tipo)}"></td>
    <td><input class="cell num" type="number" min="0" step="any" data-i="${i}" data-f="cap_real" value="${escA(v.cap_real)}"></td>
    <td>${sel(i, v.tabla)}</td>
    <td><label><input type="checkbox" data-i="${i}" data-f="activa"${v.activa === false ? '' : ' checked'}> activa</label></td></tr>`).join('');
  cont.innerHTML = `<div class="toolbar"><button class="btn" id="vasAgregar">➕ Agregar vasija</button>
    <span class="tag">${vs.filter(v => v.activa !== false).length} activas · ${visibles.length}/${vs.length} visibles</span><button type="button" class="btn" id="vasLimpiar"${filtrosVas.size?'':' hidden'}>Limpiar filtros</button><span class="msg err" id="vasErr" style="display:none"></span></div>
  <div class="scroll tall"><table data-no-filtros><thead><tr><th>N°</th><th>Tipo</th><th>Cap REAL (L)</th><th>Tabla de cubicación</th><th>Estado</th></tr></thead>
  <tbody>${filas}</tbody></table></div>`;

  cont.querySelectorAll('thead th').forEach((th,i)=>{const k=CAMPOS_VAS[i],b=document.createElement('button');b.type='button';b.className='ciw-filtro-col';b.dataset.columna=th.textContent;b.setAttribute('aria-label','Filtrar '+b.dataset.columna);b.setAttribute('aria-haspopup','dialog');b.setAttribute('aria-expanded','false');b.classList.toggle('ciw-filtro-activo',filtrosVas.has(k));b.dataset.orden=ordenVas?.k===k?(ordenVas.dir===1?'asc':'desc'):'';th.append(b);b.onclick=()=>abrirFiltroColumna(b,{label:b.dataset.columna,opciones:[...new Set(vs.map(v=>valorVas(v,k)))].sort((a,b)=>compararColumna(a,b)),seleccion:filtrosVas.get(k),onSort:dir=>{ordenVas={k,dir};renderVasijas(cont);},onApply:sel=>{if(sel===null)filtrosVas.delete(k);else filtrosVas.set(k,sel);renderVasijas(cont);}});});
  $('vasLimpiar').onclick=()=>{filtrosVas.clear();renderVasijas(cont);};
  $('vasAgregar').addEventListener('click', () => {
    filtrosVas.clear();ordenVas=null;vs.push({ num: '', tipo: '', cap_real: null, tabla: null, activa: true });
    markDirty(); renderVasijas(cont);
  });
  cont.querySelector('tbody').addEventListener('change', ev => {
    const el = ev.target, v = vs[+el.dataset.i]; if (!v) return;
    const f = el.dataset.f;
    if (f === 'activa'){
      v.activa = el.checked;
      markDirty(); renderVasijas(cont);
      return;
    }
    if (f === 'cap_real'){
      const n = Number(el.value);
      // Vacio, negativo o no numerico: lo mismo que "sin dato" (null), nunca
      // una capacidad imposible.
      v.cap_real = (el.value.trim() === '' || !Number.isFinite(n) || n < 0) ? null : n;
    }
    else if (f === 'tabla') v.tabla = el.value || null;
    else if (f === 'num'){
      const n = el.value.trim();
      // Vacio es valido (fila recien agregada, todavia sin numero asignado):
      // solo se chequea contra las demas cuando hay algo que comparar.
      const repetida = n !== '' && vs.some((o, j) => j !== +el.dataset.i && normalizarNumVasija(o.num) === normalizarNumVasija(n));
      if (repetida){ $('vasErr').textContent = `Ya existe la vasija ${n}.`; $('vasErr').style.display = ''; el.value = v.num; return; }
      $('vasErr').style.display = 'none';
      v.num = n;
    } else v[f] = el.value.trim();
    markDirty();
  });
}
