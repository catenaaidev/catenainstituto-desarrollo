import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {CAMPOS_ID} from '../public/vendimia/v6.js';
const require=createRequire(import.meta.url);let ts;try{ts=require('typescript');}catch{ts=require(join(execFileSync('npm',['root','-g'],{encoding:'utf8'}).trim(),'typescript'));}
const temp=mkdtempSync(join(tmpdir(),'ciw-lote-unico-'));
process.on('exit',()=>rmSync(temp,{recursive:true,force:true}));
for(const f of ['src/vendimia/v6.ts','src/vendimia/flujo.ts','src/respuestas.ts']){
 const source=readFileSync(f,'utf8').replace(/from '\.\.\/(auth|respuestas)'/g,"from './$1.mjs'").replace("from '../lotes/rutas'","from './rutas.mjs'").replace("from '../prensas/validacion'","from './validacion.mjs'").replace("from './plantillas-data'","from './plantillas-data.mjs'");
 writeFileSync(join(temp,f.split('/').pop().replace('.ts','.mjs')),ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText);
}
writeFileSync(join(temp,'auth.mjs'),`export async function identidad(){return {email:'test@example.invalid',rol:'admin'}};export const puedeLeer=()=>true;export const puedeEscribir=()=>true;`);
writeFileSync(join(temp,'validacion.mjs'),`export const ahoraBodega=()=> '2026-11-30T12:00:00';`);
writeFileSync(join(temp,'plantillas-data.mjs'),`export const PLANTILLAS=[];`);
writeFileSync(join(temp,'rutas.mjs'),`export async function escribirDocumento(env,doc,email,version){const r=await env.DB.prepare("UPDATE documento SET json=?,version=? WHERE modulo='lotes' AND version=?").bind(JSON.stringify(doc),version+1,version).run();return r.meta.changes===1;}`);
const {rutasV6}=await import(pathToFileURL(join(temp,'v6.mjs')));
const {CAMPOS_IDENTIFICACION}=await import(pathToFileURL(join(temp,'flujo.mjs')));
const db=new DatabaseSync(':memory:');
for(const f of readdirSync('migrations').filter(f=>f.endsWith('.sql')).sort())db.exec(readFileSync(join('migrations',f),'utf8'));
class Stmt{constructor(sql,args=[]){this.sql=sql;this.args=args;}bind(...args){return new Stmt(this.sql,args);}async first(){return db.prepare(this.sql).get(...this.args)||null;}async all(){return {results:db.prepare(this.sql).all(...this.args)};}runSync(){return {meta:{changes:Number(db.prepare(this.sql).run(...this.args).changes)}};}async run(){return this.runSync();}}
const env={DB:{prepare:sql=>new Stmt(sql),async batch(stmts){db.exec('BEGIN');try{const r=stmts.map(s=>s.runSync());db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}}};
const campos={variedad:'Chenin',distrito:'Gualtallary',proyecto:'Ensayo',vinedo:'A',ct:'B',clon:'C',id_texto:'ID',organico_convencional:'Convencional',origen:'Uva'};
const doc=()=>JSON.parse(db.prepare("SELECT json FROM documento WHERE modulo='lotes'").get().json);
const info=pid=>JSON.parse(db.prepare('SELECT informacion_id FROM vend_ingresos WHERE periodo_id=?').get(pid).informacion_id);
async function call(path,body){const r=await rutasV6(new Request('https://test.invalid/vendimia/api'+path,{method:'POST',headers:{Origin:'https://test.invalid','Content-Type':'application/json'},body:JSON.stringify(body)}),env,{},path);return {status:r.status,body:await r.json()};}
db.prepare("INSERT INTO documento(modulo,version,json) VALUES('lotes',0,?)").run(JSON.stringify({meta:{version:0},lotes:[{lote:27001,lote_sistema:'HIST-42',...campos,litros_actuales:1234}]}));
test('la precarga y la ficha solo muestran el lote principal; el campo antiguo no es obligatorio',()=>{
 const html=readFileSync('public/vendimia/index.html','utf8');const form=html.match(/<form id="form-ingreso">[\s\S]*?<\/form>/)[0];
 assert.equal((form.match(/name="lote"/g)||[]).length,1);assert.doesNotMatch(form,/lote_sistema|LOTE SISTEMA/);assert.match(form,/Siguiente número/);
 assert.deepEqual(CAMPOS_ID.map(([k])=>k),Object.keys(campos));assert.deepEqual(CAMPOS_IDENTIFICACION,Object.keys(campos));
 for(const [k] of CAMPOS_ID)assert.match(form,new RegExp(`name="${k}"`));
});
test('al confirmar un lote existente conserva el identificador histórico y los datos operativos',async()=>{
 const a=await call('/precargas',{lote:'27001',campos:{...campos,ct:'Nuevo'},confirmar:true});assert.equal(a.status,200,JSON.stringify(a.body));
 const pid=a.body.periodo_id;assert.equal(info(pid).lote_sistema,'HIST-42');assert.equal(doc().lotes[0].lote_sistema,'HIST-42');assert.equal(doc().lotes[0].litros_actuales,1234);assert.equal(doc().lotes[0].ct,'Nuevo');
 const b=await call('/precargas/'+pid,{lote:'27001',campos:{...campos,ct:'Otro'},version:a.body.version,confirmar:false});assert.equal(b.status,200);assert.equal(info(pid).lote_sistema,'HIST-42');
 const c=await call('/precargas/'+pid,{lote:'27001',campos:{...campos,ct:'Otro'},version:b.body.version,confirmar:true});assert.equal(c.status,200);assert.equal(doc().lotes[0].lote_sistema,'HIST-42');assert.equal(doc().lotes[0].ct,'Otro');
});
test('un lote nuevo se crea y confirma sin lote sistema ni duplicar el numero',async()=>{
 const a=await call('/precargas',{lote:'27002',campos,nuevo:true,confirmar:true});assert.equal(a.status,200,JSON.stringify(a.body));
 const l=doc().lotes.find(x=>x.lote===27002);assert.ok(l);assert.equal(Object.hasOwn(l,'lote_sistema'),false);assert.equal(Object.hasOwn(info(a.body.periodo_id),'lote_sistema'),false);assert.equal(CAMPOS_IDENTIFICACION.every(k=>!!info(a.body.periodo_id)[k]),true);
 const b=await call('/precargas',{lote:'27002',campos,nuevo:true,confirmar:true});assert.equal(b.status,409);
});
