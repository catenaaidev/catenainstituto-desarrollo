// Filtros de consulta: seleccion OR en una columna, AND entre columnas.
// Las tablas virtuales/editables conservan su propio motor; no se filtra su DOM.
export const valorFiltro = v => String(v ?? '').trim().replace(/\s+/g,' ');
export const coincideFiltros = (valores, filtros) => [...filtros].every(([i,s])=>s.has(valorFiltro(valores[i])));
export const opcionesColumna = (filas,i) => [...new Set(filas.map(r=>valorFiltro(r[i])))].sort((a,b)=>a.localeCompare(b,'es',{numeric:true,sensitivity:'base'}));
// Comparador de consulta: fechas ISO y dd/mm/aaaa, numeros argentinos y texto.
const fechaClave=v=>{const m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);return m?`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`:v;};
export function compararColumna(a,b,dir=1){
 a=valorFiltro(a);b=valorFiltro(b);if(!a||!b)return a===b?0:(!a?1:-1);
 const numero=v=>/^[+-]?\d+(?:[.,]\d+)*$/.test(v)?Number(v.includes(',')?v.replace(/\./g,'').replace(',','.'):v):NaN;
 const x=numero(a),y=numero(b);
 return dir*(Number.isFinite(x)&&Number.isFinite(y)?x-y:fechaClave(a).localeCompare(fechaClave(b),'es',{numeric:true,sensitivity:'base'}));
}
const estados=new WeakMap(); let menu=null, disparador=null;
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n;};
const btn=(txt,fn)=>{const n=el('button',txt);n.type='button';n.addEventListener('click',fn);return n;};
function cerrar(devolver=false){menu?.remove();menu=null;if(disparador){disparador.setAttribute('aria-expanded','false');if(devolver&&disparador.isConnected)disparador.focus();}disparador=null;}
function filasTabla(t,head){return [...t.rows].filter(r=>r!==head&&r.cells.length===head.cells.length&&[...r.cells].every(c=>c.tagName==='TD'&&c.colSpan===1&&c.rowSpan===1));}
function datosFila(r){return [...r.cells].map(c=>valorFiltro(c.textContent));}
function apta(t){
  if(!t.isConnected||t.closest('form, dialog, [contenteditable=true], [data-no-filtros], #editor-host, .jexcel, .jspreadsheet, [role=grid]'))return false;
  if(t._virtual||t.closest('.scroll')?._virtual||['tLotes','tAnalisis','tCargar'].includes(t.id))return false;
  if(t.querySelector('.th-flt, .ord-emb, [data-flt], input, select, textarea, [contenteditable=true], .ggutter'))return false;
  if(t.matches('.historial-impresion, .print-table, .gt-tabla')||t.closest('.orden-hoja,.gt-hoja,.otl-hoja,.otl-papel,[data-no-filtros]')||t.closest('[id*="impresion"], [id*="Impresion"], [class*="print-only"], [class*="hoja-ot"]'))return false;
  const head=t.rows[0];if(!head||head.cells.length<2||[...head.cells].some(c=>c.tagName!=='TH'||c.colSpan!==1||c.rowSpan!==1))return false;
  const rows=filasTabla(t,head);return rows.length>0&&rows.length===t.rows.length-1;
}
function aplicar(t,s){
  const rows=filasTabla(t,s.head);let visibles=0;
  if(s.orden && t.tBodies.length===1 && rows.every(r=>r.parentElement===t.tBodies[0])){
    const ordenadas=[...rows].sort((a,b)=>compararColumna(datosFila(a)[s.orden.i],datosFila(b)[s.orden.i],s.orden.dir));
    if(ordenadas.some((r,i)=>r!==rows[i])) for(const r of ordenadas)t.tBodies[0].append(r);
  }
  for(const r of rows){const ok=!s.filtros.size||coincideFiltros(datosFila(r),s.filtros);r.classList.toggle('ciw-filtro-oculto',!ok);if(ok)visibles++;}
  for(const [i,b] of s.botones){const activo=s.filtros.has(i);b.dataset.orden=s.orden?.i===i?(s.orden.dir===1?'asc':'desc'):'';b.closest('th')?.setAttribute('aria-sort',s.orden?.i===i?(s.orden.dir===1?'ascending':'descending'):'none');b.classList.toggle('ciw-filtro-activo',activo);b.setAttribute('aria-label','Filtrar '+b.dataset.columna+(activo?' · activo':''));b.title='Filtrar '+b.dataset.columna+(activo?' · '+s.filtros.get(i).size+' seleccionados':'');}
  s.info.textContent=s.filtros.size?`${visibles} de ${rows.length} filas visibles`:`${rows.length} filas`;
  s.limpiar.hidden=!s.filtros.size;s.barra.hidden=!s.filtros.size;
}
function posicionar(){if(!menu||!disparador?.isConnected)return cerrar();const r=disparador.getBoundingClientRect(),w=menu.offsetWidth,h=menu.offsetHeight;menu.style.left=Math.max(8,Math.min(r.left,innerWidth-w-8))+'px';menu.style.top=Math.max(8,Math.min(r.bottom+5,innerHeight-h-8))+'px';}
function abrir(t,s,i,b){
  abrirFiltroColumna(b,{label:b.dataset.columna,opciones:opcionesColumna(filasTabla(t,s.head).map(datosFila),i),seleccion:s.filtros.get(i),onSort:dir=>{s.orden={i,dir};aplicar(t,s);},onApply:sel=>{if(sel===null)s.filtros.delete(i);else s.filtros.set(i,sel);aplicar(t,s);}});
}
export function abrirFiltroColumna(b,cfg){
  if(disparador===b){cerrar(true);return;}cerrar();disparador=b;b.setAttribute('aria-expanded','true');
  const opciones=cfg.opciones,seleccion=new Set(cfg.seleccion??opciones);document.querySelectorAll('.mfilt-panel.open').forEach(p=>p.classList.remove('open'));const nombre=cfg.label||b.dataset.columna||'Columna';
  const p=el('section',undefined,'ciw-filtro-menu');p.setAttribute('role','dialog');p.setAttribute('aria-label','Filtrar '+nombre);menu=p;
  const titulo=el('strong',nombre),buscar=el('input');buscar.type='search';buscar.placeholder='Buscar valores…';buscar.setAttribute('aria-label','Buscar valores');
  const todos=el('input');todos.type='checkbox';const todosLabel=el('label',undefined,'ciw-filtro-todos');todosLabel.append(todos,el('span','Seleccionar todos los resultados'));const estado=el('small'),lista=el('div',undefined,'ciw-filtro-opciones'),acciones=el('div',undefined,'ciw-filtro-acciones');let visibles=[],limite=200;const mas=btn('Mostrar más valores',()=>{limite+=200;pintar();});
  const refrescar=()=>{const n=visibles.filter(v=>seleccion.has(v)).length;todos.checked=visibles.length>0&&n===visibles.length;todos.indeterminate=n>0&&n<visibles.length;todos.disabled=!visibles.length;estado.textContent=`${seleccion.size} de ${opciones.length} seleccionados`+(visibles.length>limite?' · '+limite+' resultados visibles':'');};
  function pintar(){const q=buscar.value.toLocaleLowerCase('es');visibles=opciones.filter(v=>(v||'(Vacío)').toLocaleLowerCase('es').includes(q));const f=document.createDocumentFragment();for(const v of visibles.slice(0,limite)){const label=el('label'),check=el('input');check.type='checkbox';check.checked=seleccion.has(v);check.addEventListener('change',()=>{if(check.checked)seleccion.add(v);else seleccion.delete(v);refrescar();});label.append(check,el('span',v||'(Vacío)'));f.append(label);}lista.replaceChildren(f);mas.hidden=visibles.length<=limite;refrescar();}
  buscar.addEventListener('input',()=>{limite=200;pintar();});
  todos.addEventListener('change',()=>{for(const v of visibles){if(todos.checked)seleccion.add(v);else seleccion.delete(v);}pintar();});
  const orden=el('div',undefined,'ciw-filtro-orden');if(cfg.onSort)orden.append(btn('↑ Orden ascendente',()=>{cerrar();cfg.onSort(1);}),btn('↓ Orden descendente',()=>{cerrar();cfg.onSort(-1);}));
  acciones.append(btn('Quitar filtro',()=>{cerrar(true);cfg.onApply(null);}),btn('Cancelar',()=>cerrar(true)),btn('Aplicar',()=>{cerrar(true);cfg.onApply(opciones.every(v=>seleccion.has(v))?null:new Set(seleccion));}));
  p.append(titulo,orden,buscar,todosLabel,estado,lista,mas,acciones);document.body.append(p);pintar();posicionar();buscar.focus();
}
function montar(t){
  const previo=estados.get(t);if(previo&&apta(t)&&previo.head===t.rows[0]&&[...previo.botones.values()].every(b=>b.isConnected)){aplicar(t,previo);return;}
  if(previo){previo.barra.remove();previo.botones.forEach(b=>{b.parentElement?.classList.remove('ciw-filtro-cabecera');b.remove();});for(const r of t.rows)r.classList.remove('ciw-filtro-oculto');estados.delete(t);}
  if(!apta(t))return;const head=t.rows[0],s={head,filtros:new Map(),botones:new Map(),orden:null};estados.set(t,s);
  [...head.cells].forEach((th,i)=>{const nombre=th.textContent.trim().replace(/\s*[▲▼]\s*$/,'');if(!nombre||/^(acciones?|editar|eliminar|ver|opciones)$/i.test(nombre)||th.querySelector('button,a,input,select'))return;const b=btn('',e=>{e.preventDefault();e.stopPropagation();abrir(t,s,i,b);});b.className='ciw-filtro-col';b.dataset.columna=nombre;b.setAttribute('aria-expanded','false');b.title='Filtrar '+nombre;b.setAttribute('aria-haspopup','dialog');th.classList.add('ciw-filtro-cabecera');th.append(b);s.botones.set(i,b);});
  if(!s.botones.size){estados.delete(t);return;}
  s.barra=el('div',undefined,'ciw-filtro-barra');s.info=el('span');s.limpiar=btn('Quitar todos los filtros',()=>{s.filtros.clear();aplicar(t,s);});s.barra.append(s.info,s.limpiar);t.before(s.barra);aplicar(t,s);
}
// Se monta solo en tablas de lectura simples. El orden es de consulta; no cambia datos, exportacion o permisos.
export function activarFiltrosTablas(){
  if(window.__ciwFiltrosTablasActivo)return;window.__ciwFiltrosTablasActivo=true;
  const pendientes=new Set();let raf=0;
  function agregar(t){if(t?.tagName==='TABLE'&&!t._virtual&&!t.closest('.scroll')?._virtual&&!['tLotes','tAnalisis','tCargar'].includes(t.id))pendientes.add(t);}
  function procesar(){raf=0;for(const t of pendientes)montar(t);pendientes.clear();}
  function programar(){if(pendientes.size&&!raf)raf=requestAnimationFrame(procesar);}
  document.querySelectorAll('table').forEach(agregar);programar();
  new MutationObserver(ms=>{for(const m of ms){if(m.target.closest?.('.ciw-filtro-menu,.ciw-filtro-barra,.ciw-filtro-col'))continue;for(const n of m.addedNodes){if(n.nodeType!==1||n.matches('.ciw-filtro-menu,.ciw-filtro-barra,.ciw-filtro-col'))continue;if(n.tagName==='TABLE')agregar(n);else if(n.tagName==='TBODY'||n.tagName==='THEAD'||n.tagName==='TR')agregar(n.closest('table'));else n.querySelectorAll?.('table').forEach(agregar);}}programar();if(disparador&&!disparador.isConnected)cerrar();}).observe(document.body,{childList:true,subtree:true});
  document.addEventListener('pointerdown',e=>{if(menu&&!menu.contains(e.target)&&!disparador?.contains(e.target))cerrar();});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&menu){e.stopPropagation();cerrar(true);}});window.addEventListener('resize',posicionar);window.addEventListener('scroll',e=>{if(menu&&!menu.contains(e.target instanceof Node?e.target:null))cerrar();},true);
}
if(typeof window!=='undefined')window.CIWColumnas={abrir:abrirFiltroColumna,cerrar:()=>cerrar(),comparar:compararColumna};
if(typeof document!=='undefined'&&typeof MutationObserver!=='undefined'){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',activarFiltrosTablas,{once:true});else activarFiltrosTablas();}
