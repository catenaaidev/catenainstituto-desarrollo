/* ===== Órdenes de trabajo — imprimir / programar la impresión de una OT =====
 * Cliente de POST /ordenes/api/imprimir (src/ordenes/imprimir.ts). La cola es
 * la que consume el agente de la bodega: acá solo se encola, se programa y se
 * muestra el estado. Nunca dice "impreso" sin la confirmación de una persona:
 *   en_cola → (agente) tomado → enviado → (persona) confirmado | error | cancelado
 * Para engancharlo desde otro módulo:
 *   import { abrirDialogoImpresion } from '/ordenes/js/imprimir-programar.js';
 *   abrirDialogoImpresion({ origen: 'lotes', id, numero, html });   // html = documento A4 completo
 */
'use strict';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

export const ESTADOS_IMPRESION = {
  en_cola: 'En cola', tomado: 'Enviándose a la impresora', enviado: 'Enviado a la impresora (falta confirmar que salió)',
  confirmado: 'Impresión confirmada', error: 'Error', cancelado: 'Cancelado',
};
export const etiquetaEstado = e => ESTADOS_IMPRESION[e] || String(e || '');
export const DIAS = [[1, 'Lun'], [2, 'Mar'], [3, 'Mié'], [4, 'Jue'], [5, 'Vie'], [6, 'Sáb'], [7, 'Dom']];
export const textoDias = dias => (dias || []).map(d => (DIAS.find(x => x[0] === d) || [0, d])[1]).join(', ');

/** Arma el cuerpo del POST según lo elegido en el diálogo. Devuelve {error} si falta algo. */
export function cuerpoImpresion(base, { modo, fechaHora, dias, hora }){
  if (modo === 'ahora') return { ...base };
  if (modo === 'fecha'){
    const t = Date.parse(fechaHora);
    if (!fechaHora || !Number.isFinite(t)) return { error: 'Elegí la fecha y la hora.' };
    return { ...base, programada_para: new Date(t).toISOString() };
  }
  if (modo === 'semana'){
    if (!(dias || []).length) return { error: 'Elegí al menos un día de la semana.' };
    if (!/^\d{2}:\d{2}$/.test(hora || '')) return { error: 'Elegí la hora.' };
    return { ...base, dias: [...dias].map(Number).sort(), hora };
  }
  return { error: 'Elegí cómo imprimir.' };
}

async function pedir(ruta, body){
  const r = await fetch('/ordenes/api/' + ruta, body === undefined ? { cache: 'no-store' }
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.detalles && j.detalles[0]) || j.error || ('Error ' + r.status));
  return j;
}

const fmtHora = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }); };

function estadoHtml(est){
  const trab = (est.trabajos || []).map(t =>
    `<li><span class="ci-pill ${t.estado === 'confirmado' ? 'ok' : t.estado === 'error' ? 'mal' : 'neutro'}">${esc(etiquetaEstado(t.estado))}</span> ` +
    `<span class="oi-mut">${esc(fmtHora(t.actualizado || t.creado))}${t.error ? ' · ' + esc(t.error) : ''}</span>` +
    (est.puedeEditar && t.estado === 'enviado' ? ` <button type="button" class="btn" data-conf="${esc(t.id)}">Confirmar que salió</button>` : '') +
    (est.puedeEditar && (t.estado === 'en_cola' || t.estado === 'error') ? ` <button type="button" class="btn" data-canc="${esc(t.id)}">Cancelar</button>` : '') + `</li>`);
  const progs = (est.programas || []).map(p =>
    `<li><span class="ci-pill aviso">Programada</span> ${p.tipo === 'semanal' ? `cada ${esc(textoDias(p.dias))} ${esc(p.hora)}` : esc(fmtHora(p.proxima))}` +
    (p.tipo === 'semanal' ? ` <span class="oi-mut">(próxima ${esc(fmtHora(p.proxima))})</span>` : '') +
    (est.puedeEditar ? ` <button type="button" class="btn" data-cprog="${esc(p.id)}">Quitar</button>` : '') + `</li>`);
  const todo = [...progs, ...trab];
  return todo.length ? `<ul class="oi-lista">${todo.join('')}</ul>` : `<p class="oi-mut">Todavía no hay impresiones de esta orden.</p>`;
}

/** Abre el diálogo. `orden`: { origen, id, numero, html }. Devuelve una promesa que se resuelve al cerrarlo. */
export function abrirDialogoImpresion(orden){
  return new Promise(resolver => {
    const ov = document.createElement('div');
    ov.className = 'overlay show';
    ov.innerHTML = `<div class="box oi-box" role="dialog" aria-modal="true" aria-labelledby="oiT">` +
      `<h3 id="oiT">Imprimir OT ${esc(orden.numero || '')}</h3>` +
      `<form id="oiForm" class="oi-form">` +
      `<label><input type="radio" name="oiModo" value="ahora" checked> Mandar a la cola ahora</label>` +
      `<label><input type="radio" name="oiModo" value="fecha"> Programar una fecha y hora</label>` +
      `<div class="oi-sub" id="oiFecha" hidden><input type="datetime-local" id="oiFechaHora" aria-label="Fecha y hora"></div>` +
      `<label><input type="radio" name="oiModo" value="semana"> Repetir ciertos días de la semana</label>` +
      `<div class="oi-sub" id="oiSemana" hidden><div class="oi-dias" role="group" aria-label="Días">` +
      DIAS.map(([n, t]) => `<label><input type="checkbox" name="oiDia" value="${n}"> ${t}</label>`).join('') +
      `</div><label>Hora <input type="time" id="oiHora" value="07:00"></label></div>` +
      `<p class="oi-mut">La impresión sale cuando el agente de la bodega la toma de la cola; después hay que confirmar que salió en papel.</p>` +
      `<div class="msg" id="oiMsg" role="status" aria-live="polite" hidden></div>` +
      `<div><button type="submit" class="btn primary" id="oiOk">Imprimir / programar</button> <button type="button" class="btn" id="oiCerrar">Cerrar</button></div>` +
      `</form><h4 class="oi-h">Estado</h4><div id="oiEstado"><p class="oi-mut">Cargando…</p></div></div>`;
    document.body.appendChild(ov);
    const $ = s => ov.querySelector(s);
    const msg = (t, tipo) => { const m = $('#oiMsg'); m.hidden = !t; m.className = 'msg ' + (tipo || 'info'); m.textContent = t || ''; };
    const modo = () => ov.querySelector('input[name=oiModo]:checked').value;
    const cerrar = () => { ov.remove(); document.removeEventListener('keydown', tecla); resolver(); };
    const tecla = e => { if (e.key === 'Escape') cerrar(); };
    document.addEventListener('keydown', tecla);
    $('#oiCerrar').onclick = cerrar;

    async function estado(){
      try {
        const e = await pedir('imprimir?origen=' + encodeURIComponent(orden.origen) + '&id=' + encodeURIComponent(orden.id));
        $('#oiEstado').innerHTML = estadoHtml(e);
      } catch (err) { $('#oiEstado').innerHTML = `<p class="oi-mut">No se pudo leer el estado: ${esc(err.message)}</p>`; }
    }
    ov.addEventListener('change', e => {
      if (e.target.name !== 'oiModo') return;
      $('#oiFecha').hidden = modo() !== 'fecha'; $('#oiSemana').hidden = modo() !== 'semana';
    });
    ov.addEventListener('click', async e => {
      const b = e.target.closest('button[data-conf],button[data-canc],button[data-cprog]');
      if (!b) return;
      try {
        if (b.dataset.conf) await pedir('imprimir/confirmar', { id: b.dataset.conf });
        else if (b.dataset.canc) await pedir('imprimir/cancelar', { id: b.dataset.canc });
        else await pedir('imprimir/programa/cancelar', { id: b.dataset.cprog });
      } catch (err) { msg(err.message, 'err'); }
      estado();
    });
    $('#oiForm').addEventListener('submit', async e => {
      e.preventDefault();
      const base = { origen: orden.origen, id: orden.id, numero: orden.numero || '', html: orden.html };
      const cuerpo = cuerpoImpresion(base, { modo: modo(), fechaHora: $('#oiFechaHora').value,
        dias: [...ov.querySelectorAll('input[name=oiDia]:checked')].map(x => Number(x.value)), hora: $('#oiHora').value });
      if (cuerpo.error) return msg(cuerpo.error, 'err');
      $('#oiOk').disabled = true;
      try {
        const j = await pedir('imprimir', cuerpo);
        msg(j.programa ? 'Impresión programada.' : 'Quedó en la cola. Falta que el agente la tome y que confirmes que salió.', 'ok');
      } catch (err) { msg(err.message, 'err'); }
      $('#oiOk').disabled = false;
      estado();
    });
    estado();
  });
}
