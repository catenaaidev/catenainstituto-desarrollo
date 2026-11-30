import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext, Script} from 'node:vm';
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const script = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const fragment = script.slice(script.indexOf('function esc('), script.indexOf('function tarjeta(m, rol)'));
const ids = ['estado','estado-alertas','estado-config','estado-cuerpo','estado-config-cuerpo','estado-recuento'];
function setup(saved = new Map(), blocked = false) {
  const elements = Object.fromEntries(ids.map(id => [id,{open:true,hidden:true,innerHTML:'',textContent:'',addEventListener(name, fn){this[name]=fn;}}]));
  const context = {document:{getElementById:id=>elements[id]},localStorage:{getItem(k){if(blocked)throw Error('blocked');return saved.get(k);},setItem(k,v){if(blocked)throw Error('blocked');saved.set(k,v);}}};
  runInNewContext(fragment, context);
  return {elements, context, saved};
}
const alert = {nivel:'alto',modulo:'lotes',titulo:'Frecuencia <vencida>',detalle:'Analizar',enlace:'/lotes/#tablero'};
const config = {titulo:'Techo SO2',estado:'Valor por defecto',valor:'40 ppm',enlace:'/lotes/#config',ok:true};
test('Script completo valido y dos details nativos independientes',()=>{
  new Script(script);
  assert.match(html,/<details id="estado-alertas" class="estado-panel" open>/);
  assert.match(html,/<details id="estado-config" class="estado-panel" open hidden>/);
  assert.equal((html.match(/class="estado-mostrar">Mostrar/g)||[]).length,2);
  assert.equal((html.match(/class="estado-ocultar">Ocultar/g)||[]).length,2);
  assert.match(html,/\.estado-panel\[hidden\]\{display:none\}/);
});
test('Preferencias independientes, restauradas y sin afectar el otro panel',()=>{
  const {elements:e,saved}=setup();
  assert.equal(e['estado-alertas'].open,true);assert.equal(e['estado-config'].open,true);
  e['estado-alertas'].open=false;e['estado-alertas'].toggle();
  assert.equal(e['estado-config'].open,true);
  const restored=setup(saved).elements;
  assert.equal(restored['estado-alertas'].open,false);assert.equal(restored['estado-config'].open,true);
  restored['estado-config'].open=false;restored['estado-config'].toggle();
  assert.equal(setup(saved).elements['estado-config'].open,false);
});
test('Almacenamiento bloqueado no impide usar los paneles',()=>{
  const {elements:e}=setup(new Map(),true);assert.equal(e['estado-alertas'].open,true);
  e['estado-alertas'].open=false;assert.doesNotThrow(()=>e['estado-alertas'].toggle());
});
test('Datos separados, enlaces intactos, texto escapado y recuento sin alterar preferencias',()=>{
  const {elements:e,context:c}=setup();e['estado-alertas'].open=false;
  c.dibujarTablero({alertas:[alert],configuracion:[config]});
  assert.match(e['estado-cuerpo'].innerHTML,/Frecuencia &lt;vencida&gt;/);assert.match(e['estado-cuerpo'].innerHTML,/href="\/lotes\/#tablero"/);
  assert.match(e['estado-config-cuerpo'].innerHTML,/href="\/lotes\/#config"/);assert.match(e['estado-config-cuerpo'].innerHTML,/40 ppm/);
  assert.equal(e['estado-recuento'].textContent,'1 aviso · 1 de prioridad alta');assert.equal(e['estado-config'].hidden,false);assert.equal(e['estado-alertas'].open,false);
  c.dibujarTablero({});assert.match(e['estado-cuerpo'].innerHTML,/Todo en orden/);assert.equal(e['estado-config'].hidden,true);assert.equal(e['estado-recuento'].textContent,'Sin alertas');
});
test('Error de API conserva acceso a los modulos y muestra aviso en el encabezado',async()=>{
  const {elements:e,context:c}=setup();c.fetch=async()=>({ok:false,status:500});
  await c.cargarTablero();assert.equal(e.estado.hidden,false);assert.equal(e['estado-config'].hidden,true);
  assert.equal(e['estado-recuento'].textContent,'No disponible');assert.match(e['estado-cuerpo'].innerHTML,/Los módulos siguen disponibles/);
});

test('Flecha explicita a la derecha, sin saltos de linea y con orientacion segun estado',()=>{
  assert.equal((html.match(/class="estado-flecha"/g)||[]).length,2);
  assert.match(html,/\.estado-panel summary\{[^}]*flex-wrap:nowrap/);
  assert.match(html,/\.estado-accion\{[^}]*margin-left:auto/);
  assert.match(html,/\.estado-panel\[open\] \.estado-flecha svg\{transform:rotate\(180deg\)\}/);
  assert.match(html,/\.estado-flecha\{[^}]*width:34px;height:34px/);
});
