import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {accesosConfirmacionOT} from '../public/lotes/js/ciw-accesos-ot.js';
import '../public/shared/barra.js';
const {leerConsulta,urlReabrirOT,volverConsulta}=globalThis.CIBarra;
const c={token:'8a83d301-33a2-4de8-b294-312f18a3d00a',id:'ot/42 & otro'};
const ctx={email:'test@example.invalid',modulos:{lotes:'editor',barriles:'admin'}};
const storage=()=>{const m=new Map();return {setItem:(k,v)=>m.set(k,v),getItem:k=>m.get(k)??null,removeItem:k=>m.delete(k)};};
const qs='?'+new URLSearchParams({ciw_consulta:c.token,ciw_ot:c.id});
test('consulta: permisos y rutas originales sin contexto',()=>{
 assert.equal(accesosConfirmacionOT({modulos:ctx.modulos},c),'');
 const h=accesosConfirmacionOT({...ctx,modulos:{lotes:'editor'}});
 assert.doesNotMatch(h,/\/barriles\//);assert.match(h,/\/lotes\/#lotes/);assert.match(h,/rel="noopener noreferrer"/);
});
test('consulta: cada enlace interno conserva identificador y token, incluso con hash',()=>{
 const h=accesosConfirmacionOT(ctx,c);assert.match(h,/data-ciw-ot-token="8a83d301/);
 const urls=[...h.matchAll(/href="([^"]+)" target="_blank" rel="opener"/g)].map(x=>new URL(x[1].replaceAll('&amp;','&'),'https://ciw.example'));
 assert.equal(urls.length,6);for(const u of urls){assert.equal(u.origin,'https://ciw.example');assert.equal(u.searchParams.get('ciw_ot'),c.id);assert.equal(u.searchParams.get('ciw_consulta'),c.token);}
 assert.ok(urls.some(u=>u.pathname==='/inventario/'));assert.ok(urls.some(u=>u.pathname==='/' ));assert.ok(urls.some(u=>u.hash==='#mapa'));
});
test('consulta: mantiene contexto de pestaña al navegar y recargar',()=>{
 const st=storage();assert.equal(leerConsulta('',st),null);assert.deepEqual(leerConsulta(qs,st),c);assert.deepEqual(leerConsulta('',st),c);
 assert.equal(leerConsulta('?ciw_consulta=mal&ciw_ot=x',st),null);assert.equal(leerConsulta('',st),null);
 assert.deepEqual(leerConsulta(qs,undefined),c);
});
test('retorno: solo enfoca la instancia viva exacta, no recarga ni modifica el formulario',()=>{
 let focus=0,close=0;const formulario={litros:'108',paso:2};const origen={closed:false,location:{origin:'https://ciw.example'},document:{querySelector:s=>s===`#overlay[open] #otcRaiz [data-ciw-ot-token="${c.token}"]`?formulario:null},focus(){focus++}};
 const w={opener:origen,location:{origin:'https://ciw.example'},close(){close++}};
 assert.equal(volverConsulta(c,w),true);assert.equal(focus,1);assert.equal(close,1);assert.deepEqual(formulario,{litros:'108',paso:2});
 origen.document.querySelector=()=>null;assert.equal(volverConsulta(c,w),false);assert.equal(close,1);
});
test('retorno: pestaña cerrada, ajena o inaccesible no se manipula',()=>{
 const w={location:{origin:'https://ciw.example'},close(){assert.fail('no cerrar')}};
 for(const opener of [null,{closed:true},{location:{origin:'https://otro.example'}},{get location(){throw Error('denegado')}}])assert.equal(volverConsulta(c,{...w,opener}),false);
});
test('fallback: solo ruta interna fija, id codificado, no redirección externa',()=>{
 const u=new URL(urlReabrirOT({...c,id:'https://otro.example/?a=1'}),'https://ciw.example');assert.equal(u.origin,'https://ciw.example');assert.equal(u.pathname,'/lotes/');assert.equal(u.searchParams.get('orden'),'https://otro.example/?a=1');assert.equal(urlReabrirOT({token:'mal',id:'x'}),'/ordenes/');
});
test('integración: ambas etapas comparten contexto, la consulta se monta también en el portal y advierte si se perdió la pestaña',()=>{
 const f=readFileSync('public/lotes/js/vista-ot-confirmar.js','utf8');assert.equal((f.match(/accesosConfirmacionOT\(window.CIW, st.consulta\)/g)||[]).length,2);assert.match(f,/consulta: \{ token: crypto.randomUUID\(\)/);assert.doesNotMatch(f,/_accesosInventarioHTML/);
 const b=readFileSync('public/shared/barra.js','utf8');assert.ok(b.indexOf('function montarConsulta()')<b.indexOf('if (!g.CIW) return;'));assert.match(b,/no recupera los datos no guardados/);assert.match(b,/print\{#ciw-barra,#ciw-volver-ot\{display:none/);
});
