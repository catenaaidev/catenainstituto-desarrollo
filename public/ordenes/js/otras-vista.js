/* ===== Órdenes de trabajo — formulario de las OT "otras" =====
 * Fraccionamientos y filtrado: crear, editar, guardar (con versión), marcar
 * ejecutada / anulada, eliminar (salvo ejecutadas), imprimir A4 y programar la
 * impresión. Los datos viven en la tabla ordenes_otras (src/ordenes/otras.ts). */
'use strict';
import { defDeTipo, datosNuevos, completarDatos, limpiarTablas, filaVacia, numeroValido } from './otras-def.js';
import { hojaOtra, documentoOtra, ESTILOS_HOJA } from './otras-hoja.js';
import { abrirDialogoImpresion } from './imprimir-programar.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const hoy = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const ESTADOS = { pendiente: ['Pendiente', 'aviso'], ejecutada: ['Ejecutada', 'ok'], anulada: ['Anulada', 'neutro'] };
const ci = () => window.CI || {};
const avisar = (t, tipo) => ci().avisar ? ci().avisar(t, { tipo }) : null;

async function api(ruta, body){
  const r = await fetch('/ordenes/api/' + ruta, body === undefined ? { cache: 'no-store' }
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j };
}
const motivo = j => (j.detalles && j.detalles[0]) || j.error || 'No se pudo completar.';

/** El N° que sigue en la serie principal: la carpeta de OneDrive si está conectada
 * (igual que la Guía) y siempre lo que ya numeró la web. */
async function proponerNumero(){
  try {
    const [{ fijarEntornoOT }, { proponerNumero: proponer }] = await Promise.all([
      import('../../lotes/js/entorno-ot.js'), import('../../lotes/js/guardar-ot.js')]);
    fijarEntornoOT({ datos: () => ({}), numerosWeb: () => [], mostrarOverlay: () => {}, cerrarOverlay: () => {} });
    const n = (await proponer('principal')).numero;
    if (n) return String(n);
  } catch (_) { /* sin carpeta: se sigue con lo del servidor */ }
  return '';   // vacío: el servidor asigna el siguiente libre al guardar
}

const campoHtml = (c, v, ro) => {
  const id = 'oo_' + c.k, dis = ro ? ' disabled' : '';
  let input;
  if (c.tipo === 'area') input = `<textarea id="${id}" data-campo="${c.k}" rows="3"${dis}>${esc(v)}</textarea>`;
  else if (c.tipo === 'opciones') input = `<select id="${id}" data-campo="${c.k}"${dis}>` +
    c.opciones.map(o => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('') + `</select>`;
  else input = `<input type="text" id="${id}" data-campo="${c.k}" value="${esc(v)}"${c.tipo === 'num' ? ' inputmode="decimal"' : ''}${dis}>`;
  return `<div class="ci-campo"><label for="${id}">${esc(c.label)}</label>${input}</div>`;
};

function tablaForm(t, filas, ro){
  const cabeza = t.cols.map(c => `<th scope="col">${esc(c.label)}</th>`).join('') + (ro ? '' : '<th></th>');
  const cuerpo = filas.map((f, i) => `<tr>` + t.cols.map(c => c.tipo === 'check'
    ? `<td><input type="checkbox" data-t="${t.k}" data-i="${i}" data-c="${c.k}" aria-label="${esc(c.label)}"${f[c.k] ? ' checked' : ''}${ro ? ' disabled' : ''}></td>`
    : `<td><input type="text" data-t="${t.k}" data-i="${i}" data-c="${c.k}" value="${esc(f[c.k])}" aria-label="${esc(c.label)} (fila ${i + 1})"${c.tipo === 'num' ? ' inputmode="decimal"' : ''}${ro ? ' disabled' : ''}></td>`).join('') +
    (ro ? '' : `<td><button type="button" class="ci-btn chico" data-quitar="${t.k}" data-i="${i}" aria-label="Quitar la fila ${i + 1}">✕</button></td>`) + `</tr>`).join('');
  return `<section class="oo-bloque"><h3 class="oo-h">${esc(t.titulo)}</h3><div class="ord-tabla-caja"><table class="ci-tabla oo-tf">` +
    `<thead><tr>${cabeza}</tr></thead><tbody>${cuerpo || `<tr><td colspan="${t.cols.length + 1}" class="ord-vacia">Sin filas.</td></tr>`}</tbody></table></div>` +
    (ro ? '' : `<button type="button" class="ci-btn chico" data-agregar="${t.k}">＋ Agregar fila</button>`) + `</section>`;
}

/** Monta el formulario. { id } abre una orden guardada; { nt } crea una del tipo nt. */
export async function montarOtra(cuerpo, { id, nt, volver }){
  const vista = document.createElement('div');
  vista.className = 'oo-vista';
  cuerpo.replaceChildren(vista);
  vista.innerHTML = `<p class="ord-msg">Cargando la orden…</p>`;

  let def = null, ot = null, puedeEditar = false, sucio = false, ocupado = false;

  if (id){
    const r = await api('otras?id=' + encodeURIComponent(id));
    if (!r.ok){ vista.innerHTML = `<p class="ord-msg">${r.status === 404 ? 'La orden no existe (¿se eliminó?).' : esc(motivo(r.j))}</p>`; return; }
    def = defDeTipo(r.j.tipo);
    puedeEditar = !!r.j.puedeEditar;
    ot = { id: r.j.id, numero: r.j.numero, fecha: r.j.fecha, estado: r.j.estado, version: r.j.version, emitio: r.j.emitio, datos: r.j.datos };
  } else {
    def = defDeTipo(nt);
    if (!def){ vista.innerHTML = `<p class="ord-msg">Tipo de orden desconocido.</p>`; return; }
    puedeEditar = true;
    ot = { id: '', numero: '', fecha: hoy(), estado: 'pendiente', version: 0, emitio: (window.CIW && (window.CIW.nombre || window.CIW.email)) || '', datos: datosNuevos(def) };
  }
  if (!def){ vista.innerHTML = `<p class="ord-msg">Esta orden es de un tipo que esta versión no conoce.</p>`; return; }
  ot.datos = completarDatos(def, ot.datos);
  if (!id) proponerNumero().then(n => { if (!ot.numero && n && vista.isConnected){ ot.numero = n; const i = vista.querySelector('#ooNumero'); if (i && !i.value) i.value = n; } });

  const editable = () => puedeEditar && ot.estado !== 'ejecutada';

  function pintar(){
    const ro = !editable();
    const [estTxt, estCls] = ESTADOS[ot.estado] || [ot.estado, 'neutro'];
    vista.innerHTML =
      `<style>${ESTILOS_HOJA}</style>` +
      `<div class="gt-barra oo-barra">` +
      `<a class="ci-btn" href="${esc(volver || '/ordenes/')}">← Volver</a>` +
      `<h2 class="oo-tit">${esc(def.nombre)}${ot.id ? ' · N° ' + esc(ot.numero) : ''}</h2>` +
      (ot.id ? `<span class="ci-pill ${estCls}">${esc(estTxt)}</span>` : '') +
      (def.provisorio ? `<span class="ci-pill mal" title="Sin planilla original: pendiente de definir">Formulario provisorio</span>` : '') +
      `<span class="gt-estado" id="ooEstado" role="status" aria-live="polite"></span></div>` +
      `<div class="oo-acciones">` +
      (!ro ? `<button type="button" class="ci-btn primario" data-acc="guardar">${ot.id ? 'Guardar cambios' : 'Crear orden'}</button>` : '') +
      `<button type="button" class="ci-btn" data-acc="imprimir">Imprimir A4</button>` +
      (puedeEditar ? `<button type="button" class="ci-btn" data-acc="programar">Programar impresión</button>` : '') +
      (puedeEditar && ot.id && ot.estado === 'pendiente' ? `<button type="button" class="ci-btn ok" data-acc="ejecutada" title="La orden se hizo: queda en el Historial y ya no se edita">✓ Marcar ejecutada</button>` : '') +
      (puedeEditar && ot.id && ot.estado === 'anulada' ? `<button type="button" class="ci-btn" data-acc="pendiente">Reabrir</button>` : '') +
      // Lo que descarta la orden va aparte, a la derecha y en rojo, con lo que hace dicho en el botón.
      (puedeEditar && ot.id && ot.estado !== 'ejecutada' ? `<span class="oo-peligro">` +
        (ot.estado === 'pendiente' ? `<button type="button" class="ci-btn peligro" data-acc="anulada" title="La orden no se hizo: sale de Pendientes y queda en el Historial como anulada">Anular (no se hizo)</button>` : '') +
        `<button type="button" class="ci-btn peligro" data-acc="eliminar" title="Borra la orden para siempre">Eliminar para siempre</button></span>` : '') +
      `</div>` +
      (ot.estado === 'ejecutada' ? `<p class="ord-ayuda">Una orden ejecutada no se edita ni se elimina.</p>` : '') +
      (def.id === 'traslado-recepcion' ? `<p class="ord-ayuda"><strong>Recepción documental.</strong> Confirmar esta orden no modifica litros, vasijas ni existencias. Registrá el ingreso físico por separado.</p>` : '') +
      (def.excel ? `<p class="ord-ayuda">Basada en la planilla «${esc(def.excel)}».</p>` : `<p class="ord-ayuda">No hay planilla original de este tipo: es un formulario provisorio.</p>`) +
      `<div class="oo-datos-cab">` +
      `<div class="ci-campo"><label for="ooNumero">N°</label><input type="text" id="ooNumero" inputmode="numeric" maxlength="4" value="${esc(ot.numero)}"${ro ? ' disabled' : ''}></div>` +
      `<div class="ci-campo"><label for="ooFecha">Fecha</label><input type="date" id="ooFecha" value="${esc(ot.fecha)}"${ro ? ' disabled' : ''}></div>` +
      `<div class="ci-campo"><label for="ooEmitio">Emitió</label><input type="text" id="ooEmitio" value="${esc(ot.emitio)}"${ro ? ' disabled' : ''}></div></div>` +
      `<div class="oo-campos">` + def.campos.map(c => campoHtml(c, ot.datos.campos[c.k], ro)).join('') + `</div>` +
      (def.pasos.length ? `<section class="oo-bloque"><h3 class="oo-h">Pasos (van tal cual en la hoja impresa)</h3><ol class="oo-pasos-f">` +
        def.pasos.map(p => `<li>${esc(p)}</li>`).join('') + `</ol></section>` : '') +
      def.tablas.map(t => tablaForm(t, ot.datos.tablas[t.k], ro)).join('') +
      `<div id="ooHoja" class="oo-hoja-print" aria-hidden="true"></div>`;
  }

  const estadoTxt = t => { const e = vista.querySelector('#ooEstado'); if (e) e.textContent = t || ''; };
  const datosActuales = () => limpiarTablas(def, ot.datos);

  async function guardar(){
    if (!editable()) return false;
    if (ot.numero && !numeroValido(ot.numero)){ avisar('El N° tiene que tener 4 dígitos (por ejemplo 0873).', 'mal'); return false; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ot.fecha)){ avisar('Completá la fecha.', 'mal'); return false; }
    estadoTxt('Guardando…');
    const base = { numero: ot.numero, fecha: ot.fecha, emitio: ot.emitio, datos: datosActuales() };
    let r = ot.id ? await api('otras/guardar', { id: ot.id, version: ot.version, ...base }) : await api('otras', { tipo: def.id, ...base });
    if (r.status === 409 && r.j.error === 'conflicto' && r.j.actual){
      const sobre = ci().confirmar ? await ci().confirmar({ titulo: 'Otra persona modificó esta orden', texto: 'Mientras la editabas, alguien más guardó cambios. ¿Querés guardar los tuyos encima?', si: 'Guardar los míos', peligro: true }) : false;
      if (!sobre){ estadoTxt('No se guardó: la orden cambió.'); return false; }
      ot.version = r.j.actual.version;
      r = await api('otras/guardar', { id: ot.id, version: ot.version, ...base });
    }
    if (r.status === 409 && r.j.error === 'numero_en_uso'){
      if (r.j.siguiente) ot.numero = r.j.siguiente;
      pintar(); estadoTxt('');
      avisar(motivo(r.j) + (r.j.siguiente ? ' Se propuso el ' + r.j.siguiente + '; revisalo y guardá de nuevo.' : ''), 'mal');
      return false;
    }
    if (!r.ok){ estadoTxt('No se pudo guardar.'); avisar(motivo(r.j), 'mal'); return false; }
    if (!ot.id){
      ot.id = r.j.id; ot.numero = r.j.numero;
      history.replaceState(null, '', location.pathname + '?v=otra&otra=' + encodeURIComponent(ot.id) + (volver ? '' : ''));
    }
    ot.version = r.j.version; if (r.j.numero) ot.numero = r.j.numero;
    sucio = false;
    pintar(); estadoTxt('Guardado');
    return true;
  }

  async function cambiarEstado(estado){
    const r = await api('otras/estado', { id: ot.id, estado, version: ot.version });
    if (!r.ok) return avisar(motivo(r.j), 'mal');
    ot.estado = estado; ot.version = r.j.version;
    pintar();
  }

  async function imprimir(){
    vista.querySelector('#ooHoja').innerHTML = hojaOtra({ ...ot, datos: datosActuales() }, def);
    document.body.classList.add('printing-otra');
    const quitar = () => { document.body.classList.remove('printing-otra'); window.removeEventListener('afterprint', quitar); };
    window.addEventListener('afterprint', quitar);
    window.print();
  }

  vista.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'ooNumero'){ ot.numero = t.value.replace(/\D/g, '').slice(0, 4); sucio = true; return; }
    if (t.id === 'ooFecha'){ ot.fecha = t.value; sucio = true; return; }
    if (t.id === 'ooEmitio'){ ot.emitio = t.value; sucio = true; return; }
    if (t.dataset.campo){ ot.datos.campos[t.dataset.campo] = t.value; sucio = true; return; }
    if (t.dataset.t){
      const fila = ot.datos.tablas[t.dataset.t][Number(t.dataset.i)];
      if (fila){ fila[t.dataset.c] = t.type === 'checkbox' ? (t.checked ? '1' : '') : t.value; sucio = true; }
    }
  });
  vista.addEventListener('click', async e => {
    const ag = e.target.closest('[data-agregar]'), qu = e.target.closest('[data-quitar]'), ac = e.target.closest('[data-acc]');
    if (ocupado) return;
    if (ag){
      const t = def.tablas.find(x => x.k === ag.dataset.agregar);
      ot.datos.tablas[t.k].push(filaVacia(t)); sucio = true; pintar();
      vista.querySelector(`[data-t="${t.k}"][data-i="${ot.datos.tablas[t.k].length - 1}"]`)?.focus();
    } else if (qu){
      ot.datos.tablas[qu.dataset.quitar].splice(Number(qu.dataset.i), 1); sucio = true; pintar();
    } else if (ac){
      const a = ac.dataset.acc;
      ocupado = true; vista.inert = true;
      try {
        if (a === 'guardar') await guardar();
        else if (a === 'imprimir') await imprimir();
        else if (a === 'programar'){
          if (!ot.id || sucio){ if (!(await guardar())) return; }
          await abrirDialogoImpresion({ origen: 'otras', id: ot.id, numero: ot.numero, html: documentoOtra({ ...ot, datos: datosActuales() }, def) });
        } else if (a === 'eliminar'){
          const si = ci().confirmar ? await ci().confirmar({ titulo: 'Eliminar la orden', texto: `Se borra para siempre la orden N° ${ot.numero}. No queda en el Historial y no se puede deshacer. Si solo no se hizo, usá «Anular».`, si: 'Sí, eliminar para siempre', peligro: true }) : false;
          if (!si) return;
          const r = await api('otras/eliminar', { id: ot.id, version: ot.version });
          if (!r.ok) return avisar(motivo(r.j), 'mal');
          location.href = volver || '/ordenes/?v=pendientes';
        } else if (['ejecutada', 'anulada', 'pendiente'].includes(a)){
          if (a !== 'pendiente' && ci().confirmar && !(await ci().confirmar({ titulo: a === 'ejecutada' ? 'Marcar como ejecutada' : 'Anular la orden', texto: a === 'ejecutada' ? `¿Marcar como ejecutada la orden N° ${ot.numero}? Ya no se podrá editar ni eliminar.` : `¿Anular la orden N° ${ot.numero}? Sale de Pendientes y queda en el Historial como anulada (se puede reabrir).`, si: a === 'ejecutada' ? 'Sí, ejecutada' : 'Sí, anular', peligro: a === 'anulada' }))) return;
          if (!ot.id || sucio){ if (!(await guardar())) return; }
          await cambiarEstado(a);
        }
      } catch (error) {
        estadoTxt('No se pudo completar la operación.');
        avisar('No se pudo completar. Revisá la conexión y el estado de la orden antes de reintentar.', 'mal');
      } finally { ocupado = false; vista.inert = false; }
    }
  });
  pintar();
}
