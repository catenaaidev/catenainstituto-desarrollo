/* Al deshacer o revertir una OT ya aplicada, los barriles del Inventario vuelven
 * a como estaban antes de esa OT (solo los que nadie tocó después). */
export async function deshacerBarricasDeOT(otN){
  if (!otN) return null;
  try {
    const r = await fetch('/lotes/api/ot-barricas/deshacer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ot_n: otN }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, texto: 'Los barriles no se volvieron atrás: ' + ((d.detalles && d.detalles.join(' ')) || d.error || ('error ' + r.status)) };
    if (d.sin_registro || !(d.revertidos || []).length && !(d.quedan || []).length) return { ok: true, texto: '' };
    return { ok: true, texto: (d.revertidos || []).length + ' barriles volvieron a como estaban' +
      ((d.quedan || []).length ? '; ' + d.quedan.length + ' no se tocaron porque cambiaron después (' + d.quedan.join(', ') + ')' : '') + '.' };
  } catch (e) { return { ok: false, texto: 'Sin conexión: los barriles no se volvieron atrás.' }; }
}
