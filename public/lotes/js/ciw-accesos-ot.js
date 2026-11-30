/* Navegación de consulta desde una OT: no modifica la orden ni la sesión. */
export function accesosConfirmacionOT(ctx, consulta){
  if (!ctx?.email) return '';
  const roles = ctx.modulos || {};
  const puede = m => ['admin','editor','lector'].includes(roles[m]);
  const links = [];
  if (puede('barriles')) links.push(['/barriles/#' + (roles.barriles === 'admin' ? 'inventario' : 'consulta'), 'Inventario'], ['/barriles/#' + (roles.barriles === 'admin' ? 'mapa' : 'buscar'), 'Inventario de barricas']);
  if (puede('lotes')) links.push(['/lotes/#lotes','Lotes'], ['/lotes/#inventario-tanques','Tanques']);
  if (consulta && (puede('barriles') || puede('lotes'))) links.push(['/inventario/','Inventario central']);
  links.push(['/','Sistema']);
  const token = consulta?.token, id = consulta?.id;
  const activa = typeof token === 'string' && /^[a-f0-9-]{36}$/.test(token) && typeof id === 'string' && id.length > 0 && id.length <= 200;
  const destino = url => {
    if (!activa) return url;
    const [ruta, hash] = url.split('#');
    const params = new URLSearchParams({ ciw_consulta: token, ciw_ot: id });
    return ruta + '?' + params.toString() + (hash ? '#' + hash : '');
  };
  const escape = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return '<nav class="ciw02-nav ciw02-nav--dialog" aria-label="Consultar desde la OT"' + (activa ? ' data-ciw-ot-token="' + token + '"' : '') + '><span>Consultar</span>' + links.map(([url,txt]) => `<a href="${escape(destino(url))}" target="_blank" rel="${activa ? 'opener' : 'noopener noreferrer'}">${txt}</a>`).join('') + '<small>La OT queda abierta; usá «Volver a la OT» en la consulta.</small></nav>';
}
