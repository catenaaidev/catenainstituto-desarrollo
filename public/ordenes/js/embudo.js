/* ===== Órdenes de trabajo — el embudo ▾ de un título de la tabla =====
 * Un solo panel flotante a la vez, pegado al botón ▾ (position:fixed, así no
 * lo corta el scroll de la tabla). Tres clases:
 *   - casillas: buscador + "Todas" + una casilla por valor. Sin nada elegido
 *     = todas (sin filtro), como los embudos de Lotes;
 *   - texto: un campo (N°);
 *   - fechas: desde / hasta.
 * Cada cambio llama a cfg.alCambiar enseguida: la página repinta la tabla y
 * el panel queda abierto (vive en <body>, fuera de la tabla). */
'use strict';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

let _panel = null;   // { el, emb, boton }

export function cerrarEmbudo(){
  if (!_panel) return;
  _panel.boton.setAttribute('aria-expanded', 'false');
  _panel.el.remove();
  _panel = null;
}

/** El ▾ se repinta con la tabla: el panel abierto pasa a anclarse al nuevo. */
export function reanclarEmbudo(raiz){
  if (!_panel) return;
  const b = raiz.querySelector(`[data-emb="${_panel.emb}"]`);
  if (!b){ cerrarEmbudo(); return; }
  _panel.boton = b;
  b.setAttribute('aria-expanded', 'true');
  _ubicar();
}

/** Abre (o cierra, si ya estaba abierto) el embudo de `boton`.
 *  cfg = { clase: 'casillas'|'texto'|'fechas', titulo, opciones: [{val, txt}],
 *          elegidos: [val], valor, desde, hasta, alCambiar(cambio) } */
export function alternarEmbudo(boton, cfg){
  window.CIWColumnas?.cerrar();const mismo = _panel && _panel.emb === boton.dataset.emb;
  cerrarEmbudo();
  if (mismo) return;
  const el = document.createElement('div');
  el.className = 'ord-emb-panel';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Filtrar ' + cfg.titulo);
  document.body.appendChild(el);
  _panel = { el, emb: boton.dataset.emb, boton };
  boton.setAttribute('aria-expanded', 'true');
  const titulo=document.createElement('strong');titulo.textContent=cfg.titulo;
  const contenido=document.createElement('div');
  ({ casillas: _casillas, texto: _texto, fechas: _fechas })[cfg.clase](contenido, cfg);
  el.append(titulo);
  if(cfg.onSort){const orden=document.createElement('div');orden.className='ciw-filtro-orden';for(const [dir,txt] of [[1,'↑ Orden ascendente'],[-1,'↓ Orden descendente']]){const b=document.createElement('button');b.type='button';b.textContent=txt;b.onclick=()=>{cerrarEmbudo();cfg.onSort(dir);};orden.append(b);}el.append(orden);}
  el.append(contenido);
  if(cfg.alElegir){const lista=document.createElement('div');lista.className='ord-emb-adicional';_casillas(lista,{...cfg,alCambiar:cfg.alElegir});el.append(lista);}
  _ubicar();
  el.querySelector('input')?.focus();
}

/* Debajo del botón, alineado a su borde derecho, sin salirse de la ventana. */
function _ubicar(){
  if (!_panel) return;
  const r = _panel.boton.getBoundingClientRect();
  const el = _panel.el;
  const ancho = el.offsetWidth, alto = el.offsetHeight;
  const izq = Math.max(8, Math.min(r.right - ancho, window.innerWidth - ancho - 8));
  const arriba = r.bottom + 4 + alto > window.innerHeight - 8 ? Math.max(8, r.top - alto - 4) : r.bottom + 4;
  el.style.left = izq + 'px';
  el.style.top = arriba + 'px';
}

function _casillas(el, cfg){
  const todos = cfg.opciones.map(o => o.val);
  const elegidos = new Set(cfg.elegidos?.length?cfg.elegidos:todos);
  el.innerHTML = `<input type="search" class="ord-emb-busca" placeholder="Buscar valores…" aria-label="Buscar en ${esc(cfg.titulo)}" autocomplete="off">`+
    `<label class="ord-emb-opt ord-emb-todas"><input type="checkbox" data-todas> Seleccionar todos los resultados</label><div class="ord-emb-lista">`+
    cfg.opciones.map(o=>`<label class="ord-emb-opt" data-txt="${esc(String(o.txt).toLowerCase())}"><input type="checkbox" value="${esc(o.val)}"> ${esc(o.txt)}</label>`).join('')+
    `</div><div class="ciw-filtro-acciones"><button type="button" data-quitar>Quitar filtro</button><button type="button" data-cancelar>Cancelar</button><button type="button" data-aplicar>Aplicar</button></div>`;
  const cajas=[...el.querySelectorAll('.ord-emb-lista input')],todas=el.querySelector('[data-todas]'),aplicar=el.querySelector('[data-aplicar]');
  const visibles=()=>cajas.filter(c=>!c.parentElement.hidden);
  const marcar=()=>{cajas.forEach(c=>c.checked=elegidos.has(c.value));const v=visibles(),n=v.filter(c=>c.checked).length;todas.checked=v.length>0&&n===v.length;todas.indeterminate=n>0&&n<v.length;aplicar.disabled=!elegidos.size&&todos.length>0;};
  todas.onchange=()=>{visibles().forEach(c=>todas.checked?elegidos.add(c.value):elegidos.delete(c.value));marcar();};
  cajas.forEach(c=>c.onchange=()=>{c.checked?elegidos.add(c.value):elegidos.delete(c.value);marcar();});
  el.querySelector('.ord-emb-busca').oninput=e=>{const t=e.target.value.trim().toLowerCase();cajas.forEach(c=>c.parentElement.hidden=!!t&&!c.parentElement.dataset.txt.includes(t));marcar();};
  aplicar.onclick=()=>{cerrarEmbudo();cfg.alCambiar(todos.every(v=>elegidos.has(v))?[]:[...elegidos]);};
  el.querySelector('[data-quitar]').onclick=()=>{cerrarEmbudo();cfg.alCambiar([]);};el.querySelector('[data-cancelar]').onclick=cerrarEmbudo;
  marcar();
}

function _texto(el, cfg){
  el.innerHTML = `<label class="ord-emb-campo">${esc(cfg.titulo)} contiene` +
    `<input type="search" value="${esc(cfg.valor || '')}" autocomplete="off"></label>`;
  el.querySelector('input').addEventListener('input', e => cfg.alCambiar(e.target.value));
}

function _fechas(el, cfg){
  el.innerHTML =
    `<label class="ord-emb-campo">Desde<input type="date" data-k="desde" value="${esc(cfg.desde || '')}"></label>` +
    `<label class="ord-emb-campo">Hasta<input type="date" data-k="hasta" value="${esc(cfg.hasta || '')}"></label>`;
  el.querySelectorAll('input').forEach(i => i.addEventListener('input', () =>
    cfg.alCambiar({ [i.dataset.k]: i.value })));
}

/* Clic afuera o Escape cierran. El clic en un ▾ lo maneja alternarEmbudo. */
document.addEventListener('mousedown', e => {
  if (!_panel) return;
  if (_panel.el.contains(e.target) || e.target.closest?.('[data-emb]')) return;
  cerrarEmbudo();
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !_panel) return;
  const b = _panel.boton;
  cerrarEmbudo();
  b.focus();
});
window.addEventListener('resize', _ubicar);
window.addEventListener('scroll', _ubicar, true);
