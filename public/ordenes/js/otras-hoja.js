/* ===== Órdenes de trabajo — hoja A4 de las OT "otras" (puro) =====
 * La misma hoja se imprime desde la pantalla y viaja como documento completo
 * (con sus estilos) a la cola de impresión. Todo dato cargado por un usuario
 * se escapa. */
'use strict';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const fmtFecha = f => /^\d{4}-\d{2}-\d{2}/.test(f || '') ? f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4) : (f || '');
const CAJA = '<span class="oo-caja"></span>';

export const ESTILOS_HOJA =
  '.oo-hoja{background:#fff;color:#111;font:13px Arial,sans-serif;max-width:820px;margin:0 auto;padding:18px 24px}' +
  '.oo-top{display:flex;justify-content:space-between;gap:12px;font-size:10px;color:#444;border-bottom:1px solid #999;padding-bottom:4px;margin-bottom:8px}' +
  '.oo-emp{color:#111;font-size:12px;font-weight:700}' +
  '.oo-tit{font-size:18px;font-weight:700;text-align:center;margin:6px 0 10px;border:1.5px solid #333;padding:6px 10px}' +
  '.oo-meta{display:flex;gap:26px;margin-bottom:10px}.oo-n{margin-left:auto}' +
  '.oo-banda{font-weight:700;background:#eee;padding:6px 10px;border:1.5px solid #333}' +
  '.oo-prov{margin:8px 0;padding:6px 10px;border:2px dashed #b00;color:#b00;font-weight:700;text-align:center}' +
  '.oo-datos{width:100%;border-collapse:collapse;margin:8px 0}.oo-datos th{width:30%;text-align:left;background:#f2f2f2}' +
  '.oo-datos th,.oo-datos td{border:1px solid #999;padding:5px 8px;vertical-align:top}' +
  '.oo-sub{font-weight:700;margin:14px 0 4px}' +
  '.oo-pasos{list-style:none;margin:6px 0;padding:0}.oo-pasos li{display:flex;gap:8px;align-items:flex-start;padding:4px 0;border-bottom:1px solid #ddd}' +
  '.oo-caja{display:inline-block;flex:none;width:14px;height:14px;border:1.5px solid #333;margin-top:1px}' +
  '.oo-tabla{width:100%;border-collapse:collapse;margin:4px 0 8px}.oo-tabla th{background:#f2f2f2;text-align:left}' +
  '.oo-tabla th,.oo-tabla td{border:1px solid #999;padding:4px 6px;vertical-align:top}.oo-tabla td.oo-c{width:44px;text-align:center}' +
  '.oo-instr{white-space:pre-wrap;border:1px solid #999;padding:6px 8px;margin:6px 0}' +
  '.oo-firmas{display:flex;flex-wrap:wrap;gap:10px 30px;margin-top:26px}.oo-firma{display:inline-block;min-width:140px;border-bottom:1px solid #999}' +
  '@media print{@page{size:A4;margin:12mm}.oo-hoja{max-width:none;padding:0}.oo-tabla tr{break-inside:avoid}}';

function tablaHtml(t, filas){
  if (!filas.length) return '';
  const cols = t.cols;
  return `<div class="oo-sub">${esc(t.titulo)}</div><table class="oo-tabla"><thead><tr>` +
    cols.map(c => `<th>${esc(c.label)}</th>`).join('') + `</tr></thead><tbody>` +
    filas.map(f => `<tr>` + cols.map(c => c.tipo === 'check'
      ? `<td class="oo-c">${CAJA}</td>`
      : `<td>${esc(f[c.k])}</td>`).join('') + `</tr>`).join('') + `</tbody></table>`;
}

/** ot: { numero, fecha, estado, emitio, datos: {campos, tablas} }; def: de otras-def.js. */
export function hojaOtra(ot, def){
  const campos = (ot.datos && ot.datos.campos) || {}, tablas = (ot.datos && ot.datos.tablas) || {};
  const titulo = campos.titulo || def.tituloHoja;
  const filasCampos = def.campos.filter(c => !['titulo', 'instrucciones', 'recibio'].includes(c.k) && String(campos[c.k] ?? '').trim())
    .map(c => `<tr><th>${esc(c.label)}</th><td>${esc(campos[c.k])}</td></tr>`).join('');
  const pasos = def.pasos.length
    ? `<ul class="oo-pasos">` + def.pasos.map(p => `<li>${CAJA}<span>${esc(p)}</span></li>`).join('') + `</ul>` : '';
  const instr = String(campos.instrucciones ?? '').trim();
  return `<div class="oo-hoja">` +
    `<div class="oo-top"><span class="oo-emp">CATENA INSTITUTE</span>` +
    `<span>ORDEN DE TRABAJO - RCI 08 - Rev. 02 &nbsp;·&nbsp; BODEGAS ESMERALDA S.A.</span></div>` +
    `<div class="oo-tit">Orden de Trabajo</div>` +
    `<div class="oo-meta"><span><b>Fecha:</b> ${esc(fmtFecha(ot.fecha))}</span><span class="oo-n"><b>N°</b> ${esc(ot.numero || '____')}</span></div>` +
    `<div class="oo-banda">${esc(titulo)}</div>` +
    (def.provisorio ? `<div class="oo-prov">FORMULARIO PROVISORIO — pendiente de la planilla original</div>` : '') +
    (filasCampos ? `<table class="oo-datos"><tbody>${filasCampos}</tbody></table>` : '') +
    pasos +
    def.tablas.map(t => tablaHtml(t, tablas[t.k] || [])).join('') +
    (instr ? `<div class="oo-sub">Instrucciones</div><div class="oo-instr">${esc(instr)}</div>` : '') +
    `<div class="oo-firmas"><span><b>Emitió:</b> <span class="oo-firma">${esc(ot.emitio)}</span></span>` +
    `<span><b>Firma:</b> ____________</span>` +
    `<span><b>Recibió:</b> <span class="oo-firma">${esc(campos.recibio)}</span></span></div></div>`;
}

/** Documento completo (sin scripts) para la cola de impresión. */
export function documentoOtra(ot, def){
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>OT ${esc(ot.numero)}</title>` +
    `<style>body{margin:0}${ESTILOS_HOJA}</style></head><body>${hojaOtra(ot, def)}</body></html>`;
}

const envolver = (titulo, cuerpo) => `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)}</title>` +
  `<style>body{margin:0}${ESTILOS_HOJA}</style></head><body><div class="oo-hoja">${cuerpo}</div></body></html>`;
const cabecera = (titulo, numero, fecha) =>
  `<div class="oo-top"><span class="oo-emp">CATENA INSTITUTE</span><span>ORDEN DE TRABAJO - RCI 08 - Rev. 02 &nbsp;·&nbsp; BODEGAS ESMERALDA S.A.</span></div>` +
  `<div class="oo-tit">Orden de Trabajo</div>` +
  `<div class="oo-meta"><span><b>Fecha:</b> ${esc(fmtFecha(fecha))}</span><span class="oo-n"><b>N°</b> ${esc(numero || '____')}</span></div>` +
  `<div class="oo-banda">${esc(titulo)}</div>`;

/** La guía de trabajos (foto de fotoImpresa) como documento completo. Es una
 * foto del momento: una impresión semanal sale siempre con este contenido. */
export function documentoGuia(foto, { numero = '', fecha = '' } = {}){
  let filas = '';
  for (const r of foto.renglones || []){
    filas += `<tr><td class="oo-c">${r.tipo === 'nota' ? '' : esc(r.n)}</td><td class="oo-c">${r.tipo === 'nota' ? '' : CAJA}</td><td>${r.tipo === 'nota' ? '<i>' + esc(r.texto) + '</i>' : esc(r.texto)}</td></tr>`;
  }
  return envolver('Guía de trabajos', cabecera('GUÍA DE TRABAJOS, SEGUIR ORDEN INDICADO', numero, fecha) +
    `<table class="oo-tabla"><tbody>${filas || '<tr><td>La guía está vacía.</td></tr>'}</tbody></table>` +
    `<div class="oo-firmas"><span><b>Emitió:</b> <span class="oo-firma">${esc(foto.emitio)}</span></span><span><b>Firma:</b> ____________</span>` +
    `<span><b>Recibió:</b> <span class="oo-firma">${esc(foto.recibio)}</span></span></div>`);
}

/** Resumen de una OT de Lotes o Prensas (lo que muestra la lista de Órdenes).
 * No es la hoja completa: esa se arma en su módulo. */
export function documentoResumen(o, nombreTipo){
  const lotes = (o.lotes || []).concat(o.lote_corte ? [o.lote_corte] : []);
  return envolver('OT ' + (o.numero || ''), cabecera(nombreTipo || o.tipo, o.numero, o.fecha) +
    `<table class="oo-datos"><tbody><tr><th>Lotes</th><td>${esc(lotes.join(', ') || '—')}</td></tr>` +
    `<tr><th>Origen</th><td>${esc(o.modulo)}</td></tr><tr><th>Emitió</th><td>${esc(o.emitio)}</td></tr></tbody></table>` +
    `<p>Resumen de la orden. El detalle completo (vasijas, litros, productos) se imprime desde el módulo ${esc(o.modulo)}.</p>` +
    `<div class="oo-firmas"><span><b>Ejecutó:</b> <span class="oo-firma">&nbsp;</span></span><span><b>Firma:</b> ____________</span></div>`);
}
