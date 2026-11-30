#!/usr/bin/env node
/** Preparación OFFLINE de una cosecha. No usa red, Wrangler ni escribe D1. */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { anioDeLote } from '../public/shared/anios.js';
import { fusionarAnio } from './fusionar-anio-nucleo.mjs';
import { fusionarAnioPrensas } from './fusionar-anio-prensas-nucleo.mjs';

const objeto = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const hash = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const estable = v => Array.isArray(v) ? v.map(estable) : objeto(v)
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, estable(v[k])])) : v;
function validarDocumento(d, nombre) {
  if (!objeto(d)) throw new Error(`${nombre}: debe ser un objeto JSON`);
  for (const k of ['lotes','analisis']) {
    if (!Array.isArray(d[k]) || d[k].some(x => !objeto(x))) throw new Error(`${nombre}: ${k} debe ser una lista de objetos`);
  }
}
export function leerRespaldo(crudo, modulo) {
  let d = crudo;
  if (Array.isArray(crudo)) {
    if (crudo.length !== 1 || crudo[0]?.success === false || crudo[0]?.results?.length !== 1) throw new Error('Respaldo D1 ambiguo o incompleto');
    const fila = crudo[0].results[0];
    if (fila.modulo !== undefined && fila.modulo !== modulo) throw new Error('El respaldo corresponde a otro módulo');
    d = JSON.parse(fila.json);
    if (fila.version !== undefined && Number(fila.version) !== d?.meta?.version) throw new Error('La versión de D1 y del documento no coincide');
  }
  validarDocumento(d, 'Respaldo');
  if (!Number.isSafeInteger(d.meta?.version) || d.meta.version < 0) throw new Error('El respaldo no tiene una versión válida');
  return d;
}
export function auditar(d) {
  validarDocumento(d, 'Documento');
  const mapa = new Map();
  for (const sec of ['lotes','analisis']) for (const r of d[sec]) {
    const anio = anioDeLote(r.lote) ?? 'sin_anio';
    if (!mapa.has(anio)) mapa.set(anio, {anio, lotes:0, analisis:0});
    mapa.get(anio)[sec]++;
  }
  return [...mapa.values()].sort((a,b) => String(a.anio).localeCompare(String(b.anio)));
}
export function preparar({modulo, anio, actual, convertido}) {
  if (!['lotes','prensas'].includes(modulo)) throw new Error('Módulo inválido');
  if (!Number.isInteger(anio) || anio < 2000 || anio > 2099) throw new Error('Año inválido');
  const base = leerRespaldo(actual, modulo);
  validarDocumento(convertido, 'Origen convertido');
  if (!convertido.lotes.length) throw new Error('Origen sin lotes; no se genera candidato');
  const extras = Object.keys(convertido).filter(k => !['lotes','analisis','meta'].includes(k) && Array.isArray(convertido[k]) && convertido[k].length);
  if (extras.length) throw new Error(`Origen contiene secciones no contempladas: ${extras.join(', ')}. Revisar antes de importar.`);
  if ([...base.lotes,...base.analisis].some(r => anioDeLote(r.lote) === anio)) throw new Error(`El respaldo ya contiene registros de ${anio}; requiere conciliación, no importación automática`);
  const ids = new Set();
  for (const r of convertido.lotes) {
    const id = String(r.lote).trim();
    if (anioDeLote(r.lote) !== anio) throw new Error(`Lote fuera del año seleccionado: ${id}`);
    if (ids.has(id)) throw new Error(`Lote duplicado: ${id}`);
    ids.add(id);
  }
  // Prensas guarda el identificador numérico; Lotes deja los análisis como texto.
  const origen = modulo === 'prensas' ? {...convertido,
    lotes: convertido.lotes.map(r => ({...r,lote:Number(String(r.lote).trim())})),
    analisis: convertido.analisis.map(r => {
      if (anioDeLote(r.lote) !== anio) throw new Error('Análisis con lote inválido o de otro año');
      return {...r,lote:Number(String(r.lote).trim())};
    })} : convertido;
  const {doc, reporte} = (modulo === 'prensas' ? fusionarAnioPrensas : fusionarAnio)(base, origen, anio);
  const agregados = doc.analisis.slice(base.analisis.length);
  const claves = new Set();
  let duplicados = 0;
  for (const r of agregados) {
    const clave = JSON.stringify(estable({...r,lote:String(r.lote).trim()}));
    if (claves.has(clave)) duplicados++;
    claves.add(clave);
  }
  const bloqueos = [];
  if (reporte.huerfanos.length) bloqueos.push(`Análisis sin lote maestro: ${reporte.huerfanos.join(', ')}`);
  if (duplicados) bloqueos.push(`${duplicados} análisis idénticos repetidos; revisar el origen`);
  const informe = {modulo, anio, version_respaldo:base.meta.version, version_propuesta:doc.meta.version,
    sha256_respaldo:hash(base), sha256_origen:hash(convertido), antes:auditar(base), despues:auditar(doc),
    incorporados:reporte, analisis_duplicados:duplicados, bloqueos,
    campos_lote_no_importados: modulo === 'lotes' ? ['trasiegos','ultimo_relleno'].filter(k=>convertido.lotes.some(r=>Object.hasOwn(r,k))) : [],
    estado:bloqueos.length ? 'REVISAR' : 'PREPARADO_SIN_APLICAR'};
  return {informe, candidato:bloqueos.length ? null : doc};
}
function cli(args) {
  const opts = new Map();
  for (let i=0;i<args.length;i++) {
    const k=args[i];
    if (!['--modulo','--doc','--anio','--anio-json','--salida','--auditar'].includes(k) || opts.has(k)) throw new Error(`Opción inválida o repetida: ${k}`);
    if(k==='--auditar'){opts.set(k,true);continue;}
    const v=args[++i]; if(!v||v.startsWith('--')) throw new Error(`Falta valor de ${k}`); opts.set(k,v);
  }
  const modulo=opts.get('--modulo'); if(!['lotes','prensas'].includes(modulo)) throw new Error('Indicar --modulo lotes o prensas');
  const leer=p=>JSON.parse(readFileSync(p,'utf8').replace(/^\uFEFF/,''));
  const actual=leerRespaldo(leer(opts.get('--doc')),modulo);
  if(opts.get('--auditar')) {console.table(auditar(actual));return;}
  const salida=opts.get('--salida'); if(!salida) throw new Error('Indicar una carpeta nueva con --salida');
  const {informe,candidato}=preparar({modulo,anio:Number(opts.get('--anio')),actual,convertido:leer(opts.get('--anio-json'))});
  const destino=resolve(salida); if(existsSync(destino)) throw new Error('La carpeta de salida ya existe. Elegir otra para conservar los informes.');
  mkdirSync(destino,{recursive:false});
  writeFileSync(resolve(destino,'informe.json'),JSON.stringify(informe,null,2),{flag:'wx'});
  if(candidato) writeFileSync(resolve(destino,'documento-propuesto.json'),JSON.stringify(candidato),{flag:'wx'});
  console.log(JSON.stringify(informe,null,2));
  console.log('No se escribió en la base de datos.');
  if(!candidato) process.exitCode=2;
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try {cli(process.argv.slice(2));} catch(e) {console.error(e.message);process.exitCode=1;}
}
