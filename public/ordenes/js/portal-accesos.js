/* ===== Portal — accesos rápidos y acción directa de cada alerta (puro) =====
 * Lo usa public/index.html. Cada acceso pide un rol mínimo en algún módulo: un
 * lector no ve atajos que escriben. Los más usados suben: el orden base sale
 * del rol y cada toque en este navegador suma (ver `usos`). */
'use strict';

const PESO = { lector: 1, editor: 2, admin: 3 };
const tiene = (modulos, lista, minimo) =>
  lista.some(m => (PESO[(modulos || {})[m]] || 0) >= PESO[minimo]);

/* Orden base = prioridad de un operario de bodega; `min` = rol mínimo. */
const ACCESOS = [
  { id: 'ordenes-hoy', nombre: 'Órdenes de hoy', mods: ['prensas', 'lotes'], min: 'lector', href: () => '/ordenes/?v=pendientes&cuando=hoy' },
  { id: 'cargar-analisis', nombre: 'Cargar análisis', mods: ['prensas', 'lotes'], min: 'editor',
    href: m => tiene(m, ['prensas'], 'editor') ? '/prensas/#cargar' : '/lotes/#cargar' },
  { id: 'llenado', nombre: 'Llenado de barricas', mods: ['barriles'], min: 'editor', href: () => '/barriles/#escaner' },
  { id: 'precargar-lote', nombre: 'Precargar lote', mods: ['vendimia'], min: 'editor', href: () => '/vendimia/' },
  { id: 'nueva-orden', nombre: 'Nueva orden', mods: ['prensas', 'lotes'], min: 'editor', href: () => '/ordenes/?v=nueva' },
  { id: 'buscar-barril', nombre: 'Dónde está un barril', mods: ['barriles'], min: 'lector', href: () => '/barriles/#buscar' },
];

/** Los accesos que esta persona puede usar, los más usados primero (máx. `max`).
 *  `usos` = { id: veces }. Sin usos, manda el orden base. */
export function accesosRapidos(modulos, usos = {}, max = 5){
  return ACCESOS
    .map((a, i) => ({ a, i }))
    .filter(({ a }) => tiene(modulos, a.mods, a.min))
    .sort((x, y) => ((usos[y.a.id] | 0) - (usos[x.a.id] | 0)) || x.i - y.i)
    .slice(0, max)
    .map(({ a }) => ({ id: a.id, nombre: a.nombre, href: a.href(modulos) }));
}

/** La acción directa de una alerta del tablero (además de "Ver"), o null si la
 *  persona no puede hacer esa acción (un lector solo mira). */
export function accionDeAlerta(a, modulos){
  if (!a || typeof a.enlace !== 'string') return null;
  const t = String(a.titulo || '');
  const edita = mods => tiene(modulos, mods, 'editor');
  switch (a.modulo){
    case 'ordenes':
      return { texto: 'Ver pendientes de hoy', href: a.enlace + (a.enlace.includes('?') ? '&' : '?') + 'cuando=hoy' };
    case 'lotes':
      if (!edita(['lotes'])) return null;
      return /so[2₂]|sulf/i.test(t) ? { texto: 'Armar corrección', href: '/lotes/?orden=nueva%3Acorreccion&volver=%2F' }
        : /an[aá]lisis/i.test(t) ? { texto: 'Cargar análisis', href: '/lotes/#cargar' }
        : { texto: 'Armar orden', href: '/ordenes/?v=nueva' };
    case 'prensas':
      if (!edita(['prensas'])) return null;
      return /an[aá]lisis|vencid|vencer/i.test(t) ? { texto: 'Cargar análisis', href: '/prensas/#cargar' }
        : { texto: 'Armar orden', href: '/ordenes/?v=nueva' };
    case 'barriles':
      if (!edita(['barriles'])) return null;
      return /r[oó]tulo/i.test(t) ? { texto: 'Imprimir rótulos', href: '/barriles/#rotulos' }
        : { texto: 'Revisar vasijas', href: a.enlace };
    case 'vendimia':
      if (!edita(['vendimia'])) return null;
      return /incompleta/i.test(t) ? { texto: 'Completar lote', href: '/vendimia/' }
        : /bloquead/i.test(t) ? { texto: 'Revisar bloqueadas', href: '/vendimia/' }
        : { texto: 'Ver órdenes de Vendimia', href: '/vendimia/' };
    default:
      return null;
  }
}

/** Suma un uso a `usos` (sin mutarlo). */
export const sumarUso = (usos, id) => ({ ...(usos || {}), [id]: ((usos || {})[id] | 0) + 1 });
