import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { estadoDeURL, urlDeEstado } from '../public/ordenes/js/lista.js';
import { accesosOperativos } from '../public/ordenes/js/operaciones.js';
const leer = f => readFileSync(f,'utf8');
const html=leer('public/ordenes/index.html'), app=leer('public/ordenes/js/app.js'), lotes=leer('public/lotes/index.html');
test('Cabecera y subnavegación a ancho completo, fuera del contenido',()=>{
 assert.match(html,/<header class="app-barra ord-cabecera"[\s\S]*?<\/header>\s*<div id="ordNav"><\/div>\s*<main id="ord"/);
 assert.match(html,/\.app-barra\.ord-cabecera\{position:sticky;top:var\(--ciw-h,0px\)/);
 assert.match(html,/\.ord\{max-width:1600px/);
});
test('Los botones reproducen las reglas del centro de Lotes',()=>{
 for(const sel of [' a',' a[aria-current="page"]']){
  const estilo=(s,p)=>s.slice(s.indexOf(p+'{')+p.length+1).split('}')[0];
  assert.equal(estilo(html,'.ord-nav'+sel),estilo(lotes,'#ciwCentroNav'+sel));
 }
 assert.doesNotMatch(html,/\.ord-nav a \+ a::before/);
});
test('Rutas, botón activo y permisos originales',()=>{
 for(const v of ['nueva','pendientes','historial','guia']) assert.equal(estadoDeURL(urlDeEstado({v})).v,v);
 assert.match(app,/v === _estado\.v \? ' aria-current="page"'/);
 assert.match(app,/if \(modulosEditables\(\)\.length\) v\.push/);
 assert.deepEqual(accesosOperativos({prensas:'lector'}),[]);
 assert.deepEqual(accesosOperativos({lotes:'lector'}).map(x=>x[0]),['/lotes/#movimientos','/lotes/#so2']);
 assert.match(app,/history\[reemplazar \? 'replaceState' : 'pushState'\]/);
});
test('Cabecera no aparece en impresión, mantiene la hoja RCI 08 y sus controles',()=>{
 assert.match(html,/@media print\{\s*\.ord-cabecera,\.ord-tit,#ordNav,\.gt-barra,\.gt-ctl/);
 assert.match(html,/\.gt-hoja\{max-width:none;padding:0;border-radius:0;min-height:262mm\}/);
 assert.match(html,/@page\{size:A4;margin:12mm\}/);
 assert.match(html,/@media screen and \(max-width:760px\)\{[\s\S]*?\.gt-r\{display:grid/);
});
