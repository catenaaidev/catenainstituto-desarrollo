import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { aplicar, guiaVacia } from '../public/ordenes/js/guia.js';
import { hojaGuia } from '../public/ordenes/js/guia-hoja.js';
import { crearSync } from '../public/ordenes/js/guia-sync.js';
import '../public/barriles/js/inventario.js';
globalThis.window ??= {addEventListener(){}};
globalThis.document ??= {addEventListener(){}};
const { tanqueConfirmacionOT } = await import('../public/lotes/js/ot-correcciones.js');
const ids = g => g.renglones.map(r=>r.id);
const guia = {...guiaVacia(),renglones:[{id:'a',tipo:'tarea',texto:'A'},{id:'h',tipo:'orden',ref:'prensas:1',oculta:true},{id:'b',tipo:'tarea',texto:'B'},{id:'c',tipo:'tarea',texto:'C'}]};
const op = {op:'mover-a',id:'c',destino:'a',posicion:'antes'};
test('Guía: mover varias posiciones, sin modificar la guía original',()=>{
 const nueva=aplicar(guia,op);assert.deepEqual(ids(nueva),['c','a','h','b']);assert.deepEqual(ids(guia),['a','h','b','c']);assert.deepEqual(aplicar(nueva,op),nueva);
});
test('Guía: mover después y conservar flechas',()=>{
 assert.deepEqual(ids(aplicar(guia,{...op,id:'a',destino:'c',posicion:'despues'})),['h','b','c','a']);assert.deepEqual(ids(aplicar(guia,{op:'mover',id:'a',delta:1})),['h','b','a','c']);
});
test('Guía: no mover hacia renglones ocultos, inexistentes o al mismo renglón',()=>{
 for(const destino of ['h','x','c']) assert.deepEqual(aplicar(guia,{...op,destino}),guia);
 assert.deepEqual(aplicar(guia,{...op,id:'h'}),guia);
 assert.deepEqual(aplicar(guia,{...op,posicion:'invalida'}),guia);
});
test('Guía: no mover órdenes de módulos sin acceso',()=>{
 const g={...guia,renglones:[...guia.renglones,{id:'p',tipo:'orden',ref:'prensas:2'}]};
 assert.deepEqual(aplicar(g,{...op,destino:'p'},['lotes']),g);
 assert.deepEqual(aplicar(g,{...op,id:'p'},['lotes']),g);
});
test('Guía: reordenar se guarda incluso después de un conflicto 409',async()=>{
 const otra={...guia,renglones:[{id:'n',tipo:'nota',texto:'nueva'},...guia.renglones]};
 const req=[]; const datos={guia,ordenes:[],modulos:{lotes:'editor'},version:1,puedeEditar:true};
 const sync=crearSync({ahora:()=>new Date().toISOString(),fetch:async(_,opt)=>{
  if(!opt) return new Response(JSON.stringify(datos));
  req.push(JSON.parse(opt.body));
  return req.length===1?new Response(JSON.stringify({...datos,guia:otra,version:2}),{status:409}):new Response(JSON.stringify({version:3}));
 }});
 await sync.cargar();sync.ejecutar(op);await sync.guardarYa();
 assert.deepEqual(ids(req[1].guia),['n','c','a','h','b']);assert.equal(req[1].version,2);assert.equal(sync.estado().version,3);
});
test('Guía: el agarre se ofrece a editores, las flechas quedan disponibles',()=>{
 const opts={fechaTxt:'30/11/2026',anio:'2026'};const e=hojaGuia(guia,[],{...opts,puedeEditar:true});
 // El arrastre pasó a un agarre con Pointer Events (mouse y dedo), no draggable de HTML5.
 assert.match(e,/class="gt-agarre"/);assert.match(e,/data-acc="mover-arriba"/);assert.match(e,/data-acc="mover-abajo"/);
 assert.doesNotMatch(hojaGuia(guia,[],{...opts,puedeEditar:false}),/gt-agarre/);
});
test('Guía: lector no guarda cambios',async()=>{
 let solicitudes=0;const sync=crearSync({ahora:()=>new Date().toISOString(),fetch:async()=>{solicitudes++;return new Response(JSON.stringify({guia,puedeEditar:false,modulos:{}}));}});await sync.cargar();sync.ejecutar(op);await sync.guardarYa();assert.equal(solicitudes,1);
});
test('Inventario: estados faltantes y otros se contabilizan sin editar los datos',()=>{
 const f=[{estado:'LLENO'},{estado:' vacío '},{estado:'MERMO'},{estado:''},{},{estado:'BAJA'},{estado:'__proto__'}]; const copia=structuredClone(f);
 const c=globalThis.resumenEstadosInv(f);assert.deepEqual(c,{LLENO:1,VACIO:1,MERMO:1,SIN_ESTADO:2,OTRO:2});assert.equal(Object.values(c).reduce((a,b)=>a+b,0),f.length);assert.deepEqual(f,copia);
});
test('Inventario vacío: no genera categorías ficticias',()=>assert.deepEqual(globalThis.resumenEstadosInv([]),{LLENO:0,VACIO:0,MERMO:0,SIN_ESTADO:0,OTRO:0}));
const pad=[{num:'201'},{num:'202'},{num:'203'},{num:'201202'},{num:'204',activa:false}];
const lote={vasija_actual:'T 201'};const card={lote:'26001'};
test('SO2/TH2: tanque de la OT actual antes que el del lote',()=>{
 assert.equal(tanqueConfirmacionOT(pad,lote,{plantilla:'tq-tq',destino:'T 202',lotes:[{lote:'26001',destino:'T 203'}]},card),'203');
 assert.equal(tanqueConfirmacionOT(pad,lote,{plantilla:'tq-tq',destino:'T 202'},card),'202');
});
test('SO2/TH2: preferir destino real y vasija explícita de la tarjeta',()=>{
 const ot={plantilla:'tq-tq',lotes:[{lote:'26001',destino:'T 201',destino_real:'T 202'}]};assert.equal(tanqueConfirmacionOT(pad,lote,ot,card),'202');assert.equal(tanqueConfirmacionOT(pad,lote,ot,{...card,vasija:'T 203'}),'203');
});
test('SO2/TH2: no inventar tanques en destinos ambiguos, desconocidos o inactivos',()=>{
 for(const destino of ['T 201 + T 202','T 999','T 204'])assert.equal(tanqueConfirmacionOT(pad,lote,{plantilla:'tq-tq',destino},card),'');
 assert.equal(tanqueConfirmacionOT(pad,lote,{plantilla:'tq-tq',lotes:[{lote:'26001'},{lote:'26001'}],destino:'T 202'},card),'');
});
test('SO2/TH2: barricas sin tanque; sin destino explícito se conserva el tanque del lote',()=>{
 assert.equal(tanqueConfirmacionOT(pad,lote,{plantilla:'tq-barricas'},card),'');assert.equal(tanqueConfirmacionOT(pad,lote,{},card),'201');assert.equal(tanqueConfirmacionOT(pad,lote,{destino:'T 202'},{...card,barricas:true}),'');
});
test('SO2/TH2: no reutilizar litros al cambiar a otro tanque',()=>{
 const s=readFileSync('public/lotes/js/vista-ot-correcciones.js','utf8');assert.match(s,/tanque && tanque !== tanqueActual \? ''/);assert.match(s,/if \(k === 'tanque'\)\{\s*sec.querySelector\('\[data-k="litros"\]'\).value = ''/);
});
