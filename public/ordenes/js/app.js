/* ===== Órdenes de trabajo — la página =====
 * Portada con tres tarjetas, y las vistas Nueva orden / Pendientes / Historial.
 * El estado (vista, filtros de los embudos y orden) vive en la URL: se puede
 * copiar y recargar. */
'use strict';
import { buscarTipos, nombreDeTipo, modulosEditablesDe, puedeEmitirOtras, accionEnter } from './catalogo.js';
import { filtrar, conEtiquetaModulo, contarPendientes, estadoDeURL, urlDeEstado, urlAbrir, urlNueva, puedeEditarEnOrdenes,
         ordenar, opcionesDe, lista, unirLista, hayFiltros, FILTROS, ESTADO_LIMPIO,
         cuandoEfectivo, contarCuando, ordenarUrgencia, esAtrasada, puedeEjecutarDesdeLista, textoEjecutar } from './lista.js';
import { alternarEmbudo, cerrarEmbudo, reanclarEmbudo } from './embudo.js';
import { montarGuia } from './guia-vista.js';
import { montarImpresa } from './guia-impresa.js';
import { accesosOperativos } from './operaciones.js';
import { montarOtra } from './otras-vista.js';
import { abrirDialogoImpresion } from './imprimir-programar.js';
import { documentoOtra, documentoResumen } from './otras-hoja.js';
import { defDeTipo } from './otras-def.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const CIW = window.CIW || { modulos: {} };
CIW.modulos = CIW.modulos || {};
const MODULOS = ['prensas', 'lotes', 'vendimia'];
const modulosConRol = () => MODULOS.filter(m => CIW.modulos[m]);
const operaciones = () => accesosOperativos(CIW.modulos);
// Editables = con rol editor/admin Y con tipos en el catálogo.
const modulosEditables = () => { const m = modulosEditablesDe(CIW.modulos); return puedeEmitirOtras(CIW.modulos) ? [...m, 'otras'] : m; };
const NOMBRE_MOD = { prensas: 'Prensas', lotes: 'Lotes', guia: 'Guía', otras: 'Otras órdenes', vendimia: 'Vendimia' };
const ESTADOS = { pendiente: ['Pendiente', 'aviso'], ejecutada: ['Ejecutada', 'ok'], anulada: ['Anulada', 'neutro'] };
const AYUDA_NUEVA = 'Tocá el tipo de orden · con teclado: ↑ ↓ para elegir y Enter para abrir (si hay varios, Enter dos veces) · / o Ctrl+K para volver acá';
const MSG_ERROR = 'No se pudo cargar la lista de órdenes. Probá recargar.';

let _ordenes = null;          // null = cargando
let _error = false;           // la carga falló: se dice en la página
let _estado = estadoDeURL(location.search);
let _sel = 0;                 // tipo resaltado en Nueva orden
let _qNueva = '';             // lo tipeado en Nueva orden (no va a la URL)
let _enterOk = false;         // ya se eligió un tipo (↑ ↓ o un primer Enter): el próximo Enter abre
const _ejecutando = new Set(); // filas con un "ejecutada" en vuelo (no doble clic)

const aqui = () => location.pathname + location.search;
const hoy = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const fmtFecha = f => /^\d{4}-\d{2}-\d{2}/.test(f || '') ? f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4) : (f || '');

/** El estado de ir a la vista v: Pendientes ↔ Historial conservan filtros y
 *  orden; el resto arranca limpio. En Pendientes no hay filtro de Estado. */
function estadoPara(v){
  const esLista = x => x === 'pendientes' || x === 'historial';
  const base = { ...ESTADO_LIMPIO, v };
  if (esLista(v) && esLista(_estado.v)) for (const k of [...FILTROS, 'orden']) base[k] = _estado[k];
  if (v === 'pendientes') base.est = '';
  return base;
}

function ir(cambios, { reemplazar = false } = {}){
  _estado = { ..._estado, ...cambios };
  const url = location.pathname + urlDeEstado(_estado);
  history[reemplazar ? 'replaceState' : 'pushState'](null, '', url);
  pintar();
}

/* Los enlaces internos (tarjetas y sub-nav) son <a href> de verdad, para que
 * funcionen el clic del medio y "abrir en otra pestaña"; el clic común no
 * recarga: cambia la vista con pushState. */
function cablearIr(raiz){
  raiz.querySelectorAll('a[data-ir]').forEach(a => a.addEventListener('click', e => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    ir(estadoPara(a.dataset.ir));
  }));
}

/** Las vistas que ve esta persona: un lector no ve «Nueva orden». */
function vistas(){
  const v = [];
  if (modulosEditables().length) v.push(['nueva', 'Nueva orden']);
  v.push(['pendientes', 'Pendientes'], ['historial', 'Historial']);
  if (CIW.modulos.prensas || CIW.modulos.lotes) v.push(['guia', 'Guía de trabajos']);
  return v;
}

function pintarNav(){
  const nav = $('ordNav');
  const enlaces = vistas().map(([v, nombre]) =>
    `<a href="${esc(location.pathname + urlDeEstado(estadoPara(v)))}" data-ir="${v}"${v === _estado.v ? ' aria-current="page"' : ''}>${esc(nombre)}</a>`);
  nav.innerHTML = `<nav class="ord-nav" aria-label="Secciones de órdenes">` +
    `<a href="${esc(location.pathname)}" data-ir=""${!_estado.v ? ' aria-current="page"' : ''}>← Órdenes de trabajo</a>` +
    enlaces.join('') + operaciones().map(([href,nombre]) => `<a href="${esc(href)}">${esc(nombre)}</a>`).join('') +
    `</nav>`;
  cablearIr(nav);
}

function pintarPortada(){
  const n = _ordenes ? contarPendientes(_ordenes) : null;
  const conteo = _error ? '—' : n === null ? '…' : n === 1 ? '1 pendiente' : n + ' pendientes';
  const tarjetas = [];
  if (modulosEditables().length) tarjetas.push(['nueva', 'Nueva orden', 'Emití una orden de trabajo', 'Empezar →']);
  tarjetas.push(['pendientes', 'Pendientes', 'Órdenes emitidas que falta ejecutar', conteo]);
  tarjetas.push(['historial', 'Historial', 'Órdenes ejecutadas y anuladas', 'Ver →']);
  if (CIW.modulos.prensas || CIW.modulos.lotes) tarjetas.push(['guia', 'Guía de trabajos', 'Las tareas del día para la bodega, con lo pendiente', 'Abrir →']);
  $('ordCuerpo').innerHTML =
    `<ul class="ord-portada" style="--n:${Math.min(tarjetas.length + operaciones().length, 3)}">` +
    tarjetas.map(([v, nm, ds, rl]) =>
      `<li><a class="ord-tarj" href="${esc(location.pathname + urlDeEstado({ v }))}" data-ir="${v}">` +
      `<span class="ord-nm">${esc(nm)}</span><span class="ord-ds">${esc(ds)}</span>` +
      `<span class="ord-rl">${esc(rl)}</span></a></li>`).join('') +
    operaciones().map(([href,nombre,detalle]) => `<li><a class="ord-tarj" href="${esc(href)}"><span class="ord-nm">${esc(nombre)}</span><span class="ord-ds">${esc(detalle)}</span><span class="ord-rl">Abrir →</span></a></li>`).join('') +
    `</ul>` +
    (_error ? `<p class="ord-msg">${esc(MSG_ERROR)}</p>` : '');
  cablearIr($('ordCuerpo'));
}

/* ---------- Nueva orden ---------- */

function pintarNueva(){
  const cuerpo = $('ordCuerpo');
  if (!modulosEditables().length){
    cuerpo.innerHTML = `<p class="ord-msg">Solo podés consultar órdenes.</p>`;
    return;
  }
  cuerpo.innerHTML =
    `<label class="ord-sr" for="ordBusca">Buscar el tipo de orden</label>` +
    `<input type="search" id="ordBusca" class="ord-busca" placeholder="¿Qué orden vas a hacer?" autocomplete="off" ` +
    `aria-describedby="ordBuscaAyuda" value="${esc(_qNueva)}">` +
    `<p class="ord-ayuda" id="ordBuscaAyuda" aria-live="polite">${esc(AYUDA_NUEVA)}</p>` +
    `<div id="ordTipos"></div>`;
  const inp = $('ordBusca');
  inp.addEventListener('input', () => { _qNueva = inp.value; _sel = 0; _enterOk = false; pintarTipos(); });
  inp.addEventListener('keydown', e => {
    const tipos = [...document.querySelectorAll('#ordTipos .ord-tipo')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp'){
      e.preventDefault();
      if (!tipos.length) return;
      _sel = (_sel + (e.key === 'ArrowDown' ? 1 : -1) + tipos.length) % tipos.length;
      _enterOk = true;   // eligió a propósito: el Enter siguiente abre
      marcarSel(tipos); avisarEnter(tipos);
    } else if (e.key === 'Enter'){
      e.preventDefault();
      const que = accionEnter({ total: tipos.length, confirmado: _enterOk });
      const t = tipos[_sel] || tipos[0];
      if (que === 'abrir' && t) location.href = t.href;
      else if (que === 'resaltar'){ _enterOk = true; marcarSel(tipos); avisarEnter(tipos); }
    }
  });
  pintarTipos();
  inp.focus();
}

/* Dice en voz alta qué pasa con Enter (lector de pantalla incluido). */
function avisarEnter(tipos){
  const a = $('ordBuscaAyuda');
  if (!a) return;
  const t = tipos[_sel];
  const nombre = t ? t.querySelector('b')?.textContent || '' : '';
  a.textContent = tipos.length === 1 ? `Enter abre «${nombre}»`
    : tipos.length > 1 && _enterOk ? `Enter otra vez abre «${nombre}» · o tocá el que quieras`
    : AYUDA_NUEVA;
}

function marcarSel(tipos){
  tipos.forEach((a, i) => a.classList.toggle('on', i === _sel));
  tipos[_sel]?.scrollIntoView({ block: 'nearest' });
}

function pintarTipos(){
  const caja = $('ordTipos');
  if (!caja) return;
  const tipos = buscarTipos(_qNueva, modulosEditables());
  if (!tipos.length){
    caja.innerHTML = `<p class="ord-msg">Ningún tipo de orden con «${esc(_qNueva.trim())}».</p>`;
    return;
  }
  if (_sel >= tipos.length) _sel = 0;
  const volver = aqui();
  // Una columna por módulo, en el orden de MODULOS; la que no tiene tipos no se dibuja.
  caja.innerHTML = `<div class="ord-cols">` + [...MODULOS, 'otras'].map(m => {
    const deM = tipos.filter(t => t.modulo === m);
    if (!deM.length) return '';
    return `<section class="ord-col"><h2>${esc(NOMBRE_MOD[m])}</h2><ul>` +
      deM.map(t => `<li><a class="ord-tipo" href="${esc(urlNueva(t, volver))}">` +
        `<b>${esc(t.nombre)}</b><span>${esc(t.desc)}</span></a></li>`).join('') +
      `</ul></section>`;
  }).join('') + `</div>`;
  const lis = [...caja.querySelectorAll('.ord-tipo')];
  marcarSel(lis); avisarEnter(lis);
}

/* ---------- Pendientes / Historial ----------
 * Los filtros son embudos ▾ en los títulos (embudo.js) y el orden es clic en
 * el título: ▲ → ▼ → el de siempre (fecha, la más nueva arriba). */

/* Las columnas: título, clave de orden y su embudo (k = clave de filtro). */
const COLUMNAS = [
  { tit: 'N°', orden: 'numero', emb: { k: 'n', clase: 'texto' } },
  { tit: 'Tipo', orden: 'tipo', emb: { k: 'tipo', clase: 'casillas' } },
  { tit: 'Fecha', orden: 'fecha', emb: { k: 'fecha', clase: 'fechas' } },
  { tit: 'Lotes', orden: 'lotes', emb: { k: 'lote', clase: 'casillas' } },
  { tit: 'Estado', orden: 'estado', emb: { k: 'est', clase: 'casillas', soloHistorial: true } },
  { tit: 'Emitió', orden: 'emitio', emb: { k: 'emitio', clase: 'casillas' } },
];

const deLaVista = () => filtrar(_ordenes || [], { vista: _estado.v });

/* Pendientes: Hoy / Esta semana / Todas. La elección se recuerda (por pestaña
 * de la lista) en este navegador; sin elección, abre en "Hoy y atrasadas". */
const CLAVE_CUANDO = 'ciw.ordenes.cuando.';
const leerCuando = v => { try { return localStorage.getItem(CLAVE_CUANDO + v) || ''; } catch (_) { return ''; } };
const guardarCuando = (v, x) => { try { localStorage.setItem(CLAVE_CUANDO + v, x); } catch (_) { /* sin almacenamiento: no se recuerda */ } };
const CUANDO_BOTONES = [['hoy', 'Hoy y atrasadas'], ['semana', 'Esta semana'], ['todas', 'Todas']];
const cuandoActual = () => cuandoEfectivo(_estado, leerCuando(_estado.v));

function barraCuando(cuando, hoyIso){
  const n = contarCuando(deLaVista(), hoyIso);
  return `<div class="ord-cuando" role="group" aria-label="Qué órdenes pendientes ver">` + CUANDO_BOTONES.map(([k, txt]) =>
    `<button type="button" class="ord-cuando-b${k === cuando ? ' on' : ''}" data-cuando="${k}" aria-pressed="${k === cuando}">${esc(txt)} <span class="ord-cuando-n">${n[k]}</span></button>`).join('') + `</div>`;
}

/* ✓ Ejecutada desde la fila (solo las "otras"): confirma nombrando la OT, la lee
 * para tener su versión y la marca. Ejecutada no se deshace: por eso confirma. */
async function ejecutarFila(clave){
  const o = (_ordenes || []).find(x => x.modulo + ':' + x.id === clave);
  if (!o || _ejecutando.has(clave)) return;
  const ci = window.CI;
  if (!ci?.confirmar) return;
  if (!(await ci.confirmar({ titulo: 'Marcar como ejecutada', texto: textoEjecutar(o, nombreDeTipo(o.tipo)), si: 'Sí, ejecutada' }))) return;
  _ejecutando.add(clave); pintarTabla();
  try {
    const g = await fetch('/ordenes/api/otras?id=' + encodeURIComponent(o.id), { cache: 'no-store' });
    const gj = await g.json().catch(() => ({}));
    if (!g.ok) throw new Error((gj.detalles && gj.detalles[0]) || gj.error || 'No se pudo leer la orden.');
    if (!gj.puedeEditar) throw new Error('No tenés permiso para ejecutar esta orden.');
    if (gj.estado !== 'pendiente') throw new Error('La orden ya no está pendiente. Recargá la lista.');
    const r = await fetch('/ordenes/api/otras/estado', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: o.id, estado: 'ejecutada', version: gj.version }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.detalles && j.detalles[0]) || j.error || 'No se pudo marcar ejecutada.');
    o.estado = 'ejecutada';
    ci.avisar?.('Orden N° ' + (o.numero || 's/n') + ' marcada como ejecutada.', { tipo: 'ok' });
  } catch (e) {
    ci.avisar?.(e.message || 'No se pudo completar. Revisá la conexión.', { tipo: 'mal' });
  } finally { _ejecutando.delete(clave); pintarTabla(); }
}

/* Cada cambio de filtro u orden reemplaza la URL (no apila historial) y
 * repinta solo la tabla: el embudo abierto sigue abierto. */
function cambiarFiltro(cambios){
  _estado = { ..._estado, ...cambios };
  history.replaceState(null, '', location.pathname + urlDeEstado(_estado));
  pintarTabla();
}

function pintarLista(){
  cerrarEmbudo();
  $('ordCuerpo').innerHTML = `<div id="ordTabla"></div>`;
  pintarTabla();
}

/* El texto de un tipo en el embudo: con rol en los dos módulos, dice de cuál. */
function textoTipo(clave, conMod){
  const [m, t] = clave.includes(':') ? clave.split(':') : ['', clave];
  return (conMod && m ? (NOMBRE_MOD[m] || m) + ' · ' : '') + nombreDeTipo(t);
}

function cfgEmbudo(col){
  const k = col.emb.k;
  const base = { clase: col.emb.clase, titulo: col.tit, onSort:dir=>cambiarFiltro({orden:col.orden+'-'+(dir===1?'asc':'desc')}) };
  if (k === 'n') return { ...base, valor: _estado.n, alCambiar: v => cambiarFiltro({ n: v }), opciones:opcionesDe(deLaVista(),'numeros').map(v=>({val:v,txt:v})),elegidos:lista(_estado.numeros),alElegir:xs=>cambiarFiltro({numeros:unirLista(xs),n:''}) };
  if (k === 'fecha') return { ...base, desde: _estado.desde, hasta: _estado.hasta, alCambiar: c => cambiarFiltro(c),opciones:opcionesDe(deLaVista(),'fechas').map(v=>({val:v,txt:fmtFecha(v)})),elegidos:lista(_estado.fechas),alElegir:xs=>cambiarFiltro({fechas:unirLista(xs),desde:'',hasta:''}) };
  const deVista = deLaVista();
  const conMod = conEtiquetaModulo(deVista, modulosConRol());
  // Los valores de la lista, y los elegidos aunque ya no aparezcan.
  const vals = [...new Set(opcionesDe(deVista, k).concat(lista(_estado[k])))];
  const txt = k === 'tipo' ? v => textoTipo(v, conMod) : k === 'est' ? v => (ESTADOS[v] || [v])[0] : v => v;
  const opciones = vals.map(v => ({ val: v, txt: txt(v) }));
  if (k === 'tipo') opciones.sort((a, b) => a.txt.localeCompare(b.txt, 'es'));
  return { ...base, opciones, elegidos: lista(_estado[k]), alCambiar: xs => cambiarFiltro({ [k]: unirLista(xs) }) };
}

const filtroActivo = k => k === 'fecha' ? !!(_estado.desde || _estado.hasta || _estado.fechas) : k==='n'?!!(_estado.n||_estado.numeros):!!_estado[k];

function encabezado(v){
  const [ordCol, ordDir] = (_estado.orden || '').split('-');
  return `<thead><tr>` + COLUMNAS.map(c => {
    const dir = ordCol === c.orden ? ordDir : '';
    const aria = dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none';
    const emb = c.emb.soloHistorial && v !== 'historial' ? '' :
      `<button type="button" class="ord-emb${filtroActivo(c.emb.k) ? ' on' : ''}" data-emb="${c.emb.k}" ` +
      `aria-haspopup="dialog" aria-expanded="false" aria-label="Filtrar ${esc(c.tit)}" ` +
      `title="Filtrar ${esc(c.tit)}">▾</button>`;
    return `<th scope="col" aria-sort="${aria}"><span class="ord-th">` +
      `<button type="button" class="ord-ord" data-orden="${c.orden}" title="Ordenar por ${esc(c.tit)}">` +
      `${esc(c.tit)}<span class="ord-flecha" aria-hidden="true">${dir === 'asc' ? '▲' : dir === 'desc' ? '▼' : ''}</span></button>` +
      emb + `</span></th>`;
  }).join('') + `</tr></thead>`;
}

function celdaLotes(o){
  const lotes = o.lotes || [];
  if (o.lote_corte) return esc(o.lote_corte) + ` <span class="ord-mas">(corte de ${lotes.length} lote${lotes.length === 1 ? '' : 's'})</span>`;
  const vis = lotes.slice(0, 4).map(esc).join(', ');
  return vis + (lotes.length > 4 ? ` <span class="ord-mas">+${lotes.length - 4}</span>` : '');
}

function pintarTabla(){
  const caja = $('ordTabla');
  if (!caja) return;
  const v = _estado.v;
  if (_ordenes === null){ caja.innerHTML = `<p class="ord-msg">Cargando órdenes…</p>`; return; }
  if (_error){ caja.innerHTML = `<p class="ord-msg">${esc(MSG_ERROR)}</p>`; return; }
  const total = deLaVista().length;
  const h = hoy(), volver = aqui();
  const cuando = cuandoActual();
  const sel = filtrar(_ordenes, { ..._estado, vista: v, cuando, hoy: h });
  // Sin orden elegido, Pendientes va por urgencia (atrasadas, hoy, próximas); Historial, lo más nuevo arriba.
  const filas = v === 'pendientes' && !_estado.orden ? ordenarUrgencia(sel, h) : ordenar(sel, _estado.orden, { nombre: nombreDeTipo });
  const filtrado = hayFiltros(_estado), recorte = v === 'pendientes' && cuando !== 'todas';
  // Pendientes e Historial: con rol en los dos módulos, cada fila dice de cuál.
  const conMod = conEtiquetaModulo(filas, modulosConRol());
  const cuerpo = filas.length ? filas.map(o => {
    const [estTxt, estCls] = ESTADOS[o.estado] || [o.estado, 'neutro'];
    const prog = o.estado === 'pendiente' && String(o.fecha || '') > h;
    const tarde = esAtrasada(o, h), clave = o.modulo + ':' + o.id;
    return `<tr class="ord-fila">` +
      `<td><a class="ord-abrir" href="${esc(urlAbrir(o, volver))}">${esc(o.numero || '—')}</a>${puedeEditarEnOrdenes(o) ? ` <a class="ord-editar" href="${esc(urlAbrir(o, volver))}" title="Abrir la orden para editarla, anularla o eliminarla">Editar</a>` : ''}${puedeEjecutarDesdeLista(o, CIW.modulos) ? ` <button type="button" class="ord-ok" data-ejecutar="${esc(clave)}"${_ejecutando.has(clave) ? ' disabled' : ''} title="Marcar ejecutada sin abrir la orden (pide confirmación)" aria-label="Marcar ejecutada la orden ${esc(o.numero || '')}">✓ Ejecutada</button>` : ''}${puedeProgramar(o) ? ` <button type="button" class="ord-prog" data-prog="${esc(o.modulo + ':' + o.id)}" title="Imprimir o programar la impresión de esta orden">Imprimir…</button>` : ''}</td>` +
      `<td>${conMod ? `<span class="ci-pill neutro ord-mod">${esc(NOMBRE_MOD[o.modulo] || o.modulo)}</span>` : ''}${esc(nombreDeTipo(o.tipo))}${o.modulo === 'vendimia' ? ` <small>· ${esc(({programada:'Programada',emitida:'Emitida',en_ejecucion:'En ejecución',parcial:'Parcial',ejecutada:'Ejecutada',cancelada:'Cancelada'})[o.estado_origen] || o.estado_origen || '')}</small>` : ''}</td>` +
      `<td>${prog ? '<span title="Programada">📅</span> ' : ''}${esc(fmtFecha(o.fecha))}${prog ? '<span class="ord-sr"> (programada)</span>' : ''}${tarde ? ' <span class="ci-pill mal">Atrasada</span>' : o.estado === 'pendiente' && o.fecha === h ? ' <span class="ci-pill aviso">Hoy</span>' : ''}</td>` +
      `<td>${celdaLotes(o)}</td>` +
      `<td><span class="ci-pill ${estCls}">${esc(estTxt)}</span></td>` +
      `<td>${esc(o.emitio)}</td>` +
      `</tr>`;
  }).join('') : `<tr><td colspan="${COLUMNAS.length}" class="ord-vacia">${filtrado
      ? 'Ninguna orden con estos filtros.'
      : recorte ? (cuando === 'hoy' ? 'No hay órdenes para hoy ni atrasadas. Tocá «Esta semana» o «Todas» para ver las próximas.' : 'No hay órdenes pendientes esta semana. Tocá «Todas» para ver las próximas.')
      : v === 'historial' ? 'Todavía no hay órdenes en el historial.' : 'No hay órdenes pendientes.'}</td></tr>`;
  // Los títulos (y sus embudos) quedan aunque no haya filas: hay que poder sacar el filtro.
  caja.innerHTML =
    (v === 'pendientes' ? barraCuando(cuando, h) : '') +
    `<div class="ord-resumen" aria-live="polite"><span>${filtrado || recorte
      ? `${filas.length} de ${total} ${total === 1 ? 'orden' : 'órdenes'}`
      : `${total} ${total === 1 ? 'orden' : 'órdenes'}`}</span>` +
    (filtrado ? `<button type="button" class="ord-limpiar" data-limpiar>Limpiar filtros</button>` : '') +
    `</div>` +
    `<div class="ord-tabla-caja"><table class="ci-tabla ord-tabla">` +
    `<caption class="ord-sr">${v === 'historial' ? 'Historial de órdenes' : 'Órdenes pendientes'}: ${filas.length}</caption>` +
    encabezado(v) + `<tbody>${cuerpo}</tbody></table></div>`;
  reanclarEmbudo(caja);
}

/* Imprimir / programar la impresión de una fila de la lista. Las OT 'otras' salen con su
 * hoja completa; las de Lotes y Prensas, con un resumen (su hoja se arma en su módulo). */
const puedeProgramar = o => !!o && o.estado === 'pendiente' && o.modulo !== 'guia' && o.modulo !== 'vendimia' &&
  (o.modulo === 'otras' ? ['lotes', 'prensas'].some(m => ['editor', 'admin'].includes(CIW.modulos[m])) : ['editor', 'admin'].includes(CIW.modulos[o.modulo]));

async function programarFila(clave){
  const o = (_ordenes || []).find(x => x.modulo + ':' + x.id === clave);
  if (!o) return;
  let html;
  if (o.modulo === 'otras'){
    const r = await fetch('/ordenes/api/otras?id=' + encodeURIComponent(o.id));
    const j = await r.json().catch(() => null);
    const def = j && defDeTipo(j.tipo);
    if (!r.ok || !def) return window.CI?.avisar?.('No se pudo leer la orden.', { tipo: 'mal' });
    html = documentoOtra(j, def);
  } else html = documentoResumen(o, nombreDeTipo(o.tipo));
  await abrirDialogoImpresion({ origen: o.modulo, id: o.id, numero: o.numero, html });
}

/* Un solo listener para la tabla (se repinta entera en cada cambio). */
document.addEventListener('click', e => {
  const caja = $('ordTabla');
  if (!caja || !caja.contains(e.target)) return;
  const prog = e.target.closest('[data-prog]');
  if (prog){ programarFila(prog.dataset.prog); return; }
  const ejec = e.target.closest('[data-ejecutar]');
  if (ejec){ ejecutarFila(ejec.dataset.ejecutar); return; }
  const cu = e.target.closest('[data-cuando]');
  if (cu){
    // Elegir Hoy / Semana / Todas se recuerda, y suelta los filtros de búsqueda (que lo levantaban).
    guardarCuando(_estado.v, cu.dataset.cuando);
    cerrarEmbudo();
    cambiarFiltro({ cuando: cu.dataset.cuando, desde: '', hasta: '', fechas: '', n: '', numeros: '', lote: '', q: '' });
    $('ordTabla')?.querySelector(`[data-cuando="${cu.dataset.cuando}"]`)?.focus();
    return;
  }
  const emb = e.target.closest('[data-emb]');
  if (emb){
    const col = COLUMNAS.find(c => c.emb.k === emb.dataset.emb);
    if (col) alternarEmbudo(emb, cfgEmbudo(col));
    return;
  }
  const ord = e.target.closest('[data-orden]');
  if (ord){
    // ▲ → ▼ → sin orden (el de siempre).
    const [col, dir] = (_estado.orden || '').split('-');
    const k = ord.dataset.orden;
    cambiarFiltro({ orden: col !== k ? k + '-asc' : dir === 'asc' ? k + '-desc' : '' });
    $('ordTabla')?.querySelector(`[data-orden="${k}"]`)?.focus();
    return;
  }
  if (e.target.closest('[data-limpiar]')){
    cerrarEmbudo();
    cambiarFiltro(Object.fromEntries(FILTROS.map(k => [k, ''])));
  }
});

/* ---------- Armado ---------- */

function pintar(){
  pintarNav();
  if (!_estado.v) return pintarPortada();
  if (_estado.v === 'nueva') return pintarNueva();
  // Una guía ya impresa (Ver desde el Historial) se abre de solo lectura.
  if (_estado.v === 'guia' && _estado.impresa) return montarImpresa($('ordCuerpo'), { id: _estado.impresa });
  if (_estado.v === 'guia') return montarGuia($('ordCuerpo'), { volver: aqui() });
  if (_estado.v === 'otra') return montarOtra($('ordCuerpo'), { id: _estado.otra, nt: _estado.nt, volver: '/ordenes/?v=pendientes' });
  return pintarLista();
}

document.addEventListener('keydown', e => {
  // La guía tiene texto editable en <div contenteditable>, no en INPUT/TEXTAREA:
  // sin esto, escribir una fecha ("04/11") o "1/2 barril" ahí mandaba a Nueva orden.
  const enCampo = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable;
  if ((e.key === '/' && !enCampo) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')){
    if (!modulosEditables().length) return;   // un lector no tiene buscador de tipos
    e.preventDefault();
    if (_estado.v !== 'nueva') ir(estadoPara('nueva'));
    $('ordBusca')?.focus();
  }
});
window.addEventListener('popstate', () => { _estado = estadoDeURL(location.search); pintar(); });

(async function arrancar(){
  // Un lector que entra con ?v=nueva va a la portada: no puede emitir.
  if (_estado.v === 'nueva' && !modulosEditables().length){
    _estado.v = '';
    history.replaceState(null, '', location.pathname + urlDeEstado(_estado));
  }
  pintar();
  try {
    const r = await fetch('/ordenes/api/lista');
    if (!r.ok) throw new Error('http ' + r.status);
    const j = await r.json();
    _ordenes = j.ordenes || [];
    if (j.modulos) CIW.modulos = j.modulos;
  } catch (_) {
    _ordenes = [];
    _error = true;
    window.CI?.avisar?.(MSG_ERROR, { tipo: 'mal' });
  }
  // Nueva orden y la Guía no dependen de la lista: no se repintan de nuevo.
  if (_estado.v === 'nueva' || _estado.v === 'guia' || _estado.v === 'otra') return;
  // En una lista solo cambia la tabla (los embudos toman los valores al abrirse).
  if(!_estado.v)pintarPortada();else pintarTabla();
})();

// Actualización de listas de consulta, sin repintar formularios ni embudos abiertos.
let _refrescandoIntegral = false;
async function refrescarIntegral(){
  if (_refrescandoIntegral || document.hidden || _ejecutando.size || !['','pendientes','historial'].includes(_estado.v)) return;
  if (document.activeElement?.matches('input,textarea,select,[contenteditable=true]') || document.querySelector('dialog[open], .ord-emb-panel')) return;
  _refrescandoIntegral = true;
  try {
    const r=await fetch('/ordenes/api/lista',{cache:'no-store'});
    if(r.status===401||r.status===403){_ordenes=[];_error=true;if(!_estado.v)pintarPortada();else pintarTabla();return;}
    if(!r.ok) return;
    const j=await r.json();
    if(!Array.isArray(j.ordenes)||!['','pendientes','historial'].includes(_estado.v))return;
    if(_error||JSON.stringify(j.ordenes)!==JSON.stringify(_ordenes)){_ordenes=j.ordenes;_error=false;if(!_estado.v)pintarPortada();else pintarTabla();}
  } finally {_refrescandoIntegral=false;}
}
setInterval(()=>refrescarIntegral().catch(()=>{}),15000);
window.addEventListener('focus',()=>refrescarIntegral().catch(()=>{}));
