import * as fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

// Sem endpoint HTTP, autenticação alternativa, banco ou chamadas ao WhatsApp.
export async function runStorageProbe(env=process.env){
 const action=env.FDC_STORAGE_PROBE_ACTION||'disabled';
 if(action==='disabled')return {state:'DISABLED'};
 if(!['auto','cleanup'].includes(action))throw Error('Ação inválida');
 for(const [key,value] of Object.entries({RAILWAY_PROJECT_ID:'0eca9c65-548e-4363-85eb-4cb19edc7d7a',RAILWAY_ENVIRONMENT_ID:'aa8a3446-da13-45e0-9f38-886743a0308a',RAILWAY_SERVICE_ID:'fe3c4bb2-863d-4a5b-aedd-e8a3ad14d67c',RAILWAY_VOLUME_ID:'310dab56-d384-4e1d-8917-728014b580b0'}))if(env[key]!==value)throw Error('Ambiente não autorizado: '+key);
 const run=env.FDC_STORAGE_PROBE_ID;if(!/^[a-f0-9-]{36}$/.test(run||''))throw Error('Identificador de prova inválido');
 const root=await fs.realpath(env.RAILWAY_VOLUME_MOUNT_PATH||'/data/uploads');
 const upload=path.resolve(env.UPLOAD_DIR||env.UPLOADS_DIR||'/data/uploads');
 const media=path.resolve(env.UPLOADS_DIR||env.UPLOAD_DIR||'/data/uploads');
 if(upload!==root||media!==root)throw Error('Raízes de upload divergentes do volume: '+JSON.stringify({upload,media,volume:root}));
 const dir=path.join(root,'.fdc-storage-probe-'+run),manifestPath=path.join(dir,'manifest.json');
 const payloads=Object.fromEntries(['anexo.txt','comprovante.txt','midia.bin'].map(name=>[name,Buffer.from('FDC FIXTURE ISOLADA '+run+' '+name+'\n')]));
 const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
 let manifest=null;
 try{manifest=JSON.parse(await fs.readFile(manifestPath,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
 const profile=path.resolve(env.WHATSAPP_WEB_PROFILE_PATH||path.join(upload,'.waweb_profile'));
 const profileWithinVolume=profile.startsWith(root+path.sep);
 const profileExists=await fs.access(profile).then(()=>true,()=>false);
 if(!manifest){
  if(action==='cleanup'){await fs.access(dir).then(()=>{throw Error('Diretório sem manifesto: preservado')},e=>{if(e.code!=='ENOENT')throw e});return {state:'CLEAN',remaining:0}}
  await fs.mkdir(dir,{mode:0o700});
  for(const [name,bytes] of Object.entries(payloads))await fs.writeFile(path.join(dir,name),bytes,{flag:'wx',mode:0o600});
  manifest={run,deployment:env.RAILWAY_DEPLOYMENT_ID||null,hashes:Object.fromEntries(Object.entries(payloads).map(([name,bytes])=>[name,hash(bytes)]))};
  await fs.writeFile(manifestPath,JSON.stringify(manifest),{flag:'wx',mode:0o600});
  return {state:'CREATED',hashes:manifest.hashes,profileWithinVolume,profileExists};
 }
 if(manifest.run!==run)throw Error('Manifesto não pertence a esta prova');
 const entries=(await fs.readdir(dir)).sort();if(JSON.stringify(entries)!==JSON.stringify([...Object.keys(payloads),'manifest.json'].sort()))throw Error('Conteúdo desconhecido: preservado');
 for(const [name,bytes] of Object.entries(payloads)){
  const full=path.join(dir,name),stat=await fs.lstat(full);if(!stat.isFile()||stat.isSymbolicLink())throw Error('Fixture inválida');
  if(manifest.hashes[name]!==hash(bytes)||hash(await fs.readFile(full))!==hash(bytes))throw Error('Integridade divergente: '+name);
 }
 const differentDeployment=Boolean(manifest.deployment&&env.RAILWAY_DEPLOYMENT_ID&&manifest.deployment!==env.RAILWAY_DEPLOYMENT_ID);
 if(action==='cleanup'){
  for(const name of Object.keys(payloads))await fs.unlink(path.join(dir,name));await fs.unlink(manifestPath);await fs.rmdir(dir);
  await fs.access(dir).then(()=>{throw Error('Fixture não removida')},e=>{if(e.code!=='ENOENT')throw e});return {state:'CLEAN',remaining:0,hashes:manifest.hashes};
 }
 return {state:'VERIFIED',differentDeployment,hashes:manifest.hashes,profileWithinVolume,profileExists};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const result=await runStorageProbe();if(result.state!=='DISABLED')console.log('FDC_STORAGE_VOLUME_PROBE',JSON.stringify(result))}
 catch(error){console.error('FDC_STORAGE_VOLUME_PROBE_FAILED',error.message);process.exitCode=1}
}
