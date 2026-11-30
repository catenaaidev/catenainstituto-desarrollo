import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
globalThis.window ??= {addEventListener(){}};
globalThis.document ??= {addEventListener(){}};
const C = await import('../public/lotes/js/ot-correcciones.js');
const {filasRegistroAgregados} = await import('../public/lotes/js/agregados-registro.js');
const base = {lote:'26100', fecha:'2026-11-30', ot:'0980', quien:'Ana', cuando:'2026-11-30T12:00:00Z', unidad:'g'};
const ot = {id:'a',ot:'0980',estado:'pendiente',plantilla:'barricas-barricas',lotes:[{lote:'26100'}]};
test('Otro agregado: nombre libre y productos existentes',()=>{
 assert.equal(C.nombreProductoOtro(C.OTRO_PRODUCTO,' Bentonita '),'Bentonita');
 assert.ok(C.productosOtroAgregado().includes('Quitosano'));
});
test('Cantidades positivas y coma decimal',()=>{
 for(const [raw,n] of [['2,5',2.5],['.5',0.5],[10,10]]) assert.deepEqual(C.validarCantidadAgregado(raw,'kg'),{ok:true,cantidad:n,unidad:'kg'});
});
test('Cantidades inválidas no crean registros ni modifican existentes',()=>{
 const a=[];C.registrarAgregadoOT(a,{...base,producto:'DAP',cantidad:5});const antes=structuredClone(a);
 for(const cantidad of ['',0,-2,'NaN','Infinity','dos','1e3','0x10','1,2,3']){
  assert.equal(C.registrarAgregadoOT(a,{...base,producto:'DAP',cantidad}),null);
  assert.equal(C.registrarTH2(a,{...base,cantidad}),null);
 }
 assert.deepEqual(a,antes);
});
test('Unidad desconocida, identidad de OT o lote ausente no registra',()=>{
 const a=[];for(const p of [{unidad:'inventada'},{ot:''},{lote:''},{fecha:''}])assert.equal(C.registrarAgregadoOT(a,{...base,producto:'DAP',cantidad:1,...p}),null);assert.deepEqual(a,[]);
});
test('Distintos productos conviven, repetir uno actualiza sin duplicar',()=>{
 const a=[];C.registrarTH2(a,{...base,cantidad:10});C.registrarAgregadoOT(a,{...base,producto:'Quitosano',cantidad:'2,5',unidad:'kg'});C.registrarAgregadoOT(a,{...base,producto:'Bentonita',cantidad:50});C.registrarAgregadoOT(a,{...base,producto:'bentonita',cantidad:60});
 assert.equal(a[0].agregados.length,3);assert.equal(a[0].agregados.find(x=>x.producto==='bentonita').cantidad,60);assert.equal(a[0].agregados.find(x=>x.producto==='TH2').cantidad,10);
 const rows=filasRegistroAgregados({analisis:a,ordenes_trabajo:[ot]});assert.equal(rows.length,3);assert.ok(rows.every(r=>r.ot==='0980'&&r.origen==='ot'&&r.quien==='Ana'));
});
test('Preserva anulaciones, otra OT y datos de laboratorio',()=>{
 const a=[{lote:base.lote,fecha_analisis:base.fecha,ph:3.5,agregados:[{producto:'DAP',cantidad:1,ot_n:'0980',anulada:{por:'Ana'}},{producto:'DAP',cantidad:2,ot_n:'0981'}]}];C.registrarAgregadoOT(a,{...base,producto:'DAP',cantidad:3});assert.equal(a[0].ph,3.5);assert.equal(a[0].agregados.length,3);assert.ok(a[0].agregados[0].anulada);
});
test('OT pendiente editable; ejecutada, ausente, lector y lote removido bloqueados',()=>{
 assert.equal(C.permisoRegistroOT(ot,'26100','editor'),'');assert.ok(C.permisoRegistroOT({...ot,estado:'ejecutado'},'26100','editor'));assert.ok(C.permisoRegistroOT(null,'26100','editor'));assert.ok(C.permisoRegistroOT(ot,'26100','lector'));assert.ok(C.permisoRegistroOT(ot,'999','editor'));
});
test('Panel usa OT viva y valida antes de registrar',()=>{
 const s=readFileSync(new URL('../public/lotes/js/vista-ot-correcciones.js',import.meta.url),'utf8');assert.match(s,/permisoRegistroOT\(o, sec.dataset.lote, window.CIW\?\.rol\)/);assert.match(s,/validarCantidadAgregado\(_val\(sec, 'cantidad_o'\)/);assert.match(s,/validarCantidadAgregado\(_val\(sec, 'cantidad'\)/);assert.match(s,/cantidad total por lote/);
});
