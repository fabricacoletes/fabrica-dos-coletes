import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
assert.equal(process.env.CI,'true');
assert.equal(process.env.GITHUB_ACTIONS,'true');
const dir=await mkdtemp(path.join(tmpdir(),'fdc-waprof-ci-'));
const globalRef={};
let launchCalls=0, allowLaunch=false;
const mockedPuppeteer={launch:async()=>{launchCalls++;if(!allowLaunch)throw Error('Chromium nao deve iniciar durante consulta sem pareamento');return {pages:async()=>[restoredPage],close:async()=>{}}}};
let restoredPage;
const moduleExports={};
const requireMock=name=>{
 if(name==='fs')return fs;
 if(name==='path')return path;
 if(name==='puppeteer-core')return mockedPuppeteer;
 if(name==='qrcode')return {toBuffer:async()=>Buffer.from('QR')};
 throw Error('Import inesperado '+name);
};
const testedSource=readFileSync('lib/whatsapp-profile-local.ts','utf8').replace('async function ensureBrowser(){','export const __testUpdateState=updateState;\nasync function ensureBrowser(){');
vm.runInNewContext(ts.transpileModule(testedSource,{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}
}).outputText,{exports:moduleExports,require:requireMock,process:{env:{WHATSAPP_WEB_PROFILE_PATH:dir}},globalThis:globalRef,Buffer,console,setTimeout,fetch:()=>{throw Error('rede nao permitida')},Map,Date});
try{
 const status=await moduleExports.getWhatsappProfileStatus();
 assert.equal(status.state,'INATIVO');
 assert.equal(status.needsPairing,true);
 assert.equal(status.savedSession,false);
 assert.equal(fs.existsSync(path.join(dir,'.fabrica-linked')),false);
 const src=readFileSync('lib/whatsapp-profile-local.ts','utf8');
 const region=src.slice(src.indexOf('async function updateState()'),src.indexOf('async function ensureBrowser()'));
 assert.equal((region.match(/markLinked\(\)/g)||[]).length,1);
 assert.match(region,/if\(await isConnected\(page\)\)\{/);
 assert.doesNotMatch(region,/if\(rt\.sawQr\)\{\s*markLinked\(\)/);
 let stage='qr',evals=0;
 const page={
   async evaluate(){evals++;return stage==='connected'?true:(stage==='qr'&&evals===2?'QR_TEST_DATA':false)},
   async $(selector){return null}
 };
 const state={browser:{},page,state:'INATIVO',error:null,qrData:null,sawQr:false,starting:false,cache:new Map()};
 globalRef.__whatsappWebProfileRuntime=state;
 await moduleExports.__testUpdateState();
 assert.equal(state.state,'AGUARDANDO_QR');
 assert.equal(fs.existsSync(path.join(dir,'.fabrica-linked')),false);
 stage='gone';evals=0;
 await moduleExports.__testUpdateState();
 assert.equal(state.state,'SINCRONIZANDO');
 assert.equal(fs.existsSync(path.join(dir,'.fabrica-linked')),false);
 stage='connected';evals=0;
 await moduleExports.__testUpdateState();
 assert.equal(state.state,'CONECTADO');
 assert.equal(fs.existsSync(path.join(dir,'.fabrica-linked')),true);
 allowLaunch=true;
 restoredPage={
   ...page,
   async evaluate(){return true},
   async setUserAgent(){},async setExtraHTTPHeaders(){},
   async evaluateOnNewDocument(){},on(){},async goto(){return null}
 };
 globalRef.__whatsappWebProfileRuntime=null;
 const restored=await moduleExports.getWhatsappProfileStatus();
 assert.equal(restored.savedSession,true);
 assert.equal(restored.ready,true);
 assert.equal(restored.needsPairing,false);
 assert.equal(launchCalls,1);
 allowLaunch=false;
 globalRef.__whatsappWebProfileRuntime=null;
 const failedRestore=await moduleExports.getWhatsappProfileStatus();
 assert.equal(failedRestore.state,'ERRO');
 assert.equal(failedRestore.savedSession,true);
 assert.equal(failedRestore.ready,false);
 assert.equal(fs.existsSync(path.join(dir,'.fabrica-linked')),true);
 console.log('WHATSAPP_PROFILE_ISOLADO: 19 verificacoes aprovadas; QR, desaparecimento e conexao simulados, sem rede');
}finally{await rm(dir,{recursive:true,force:true});console.log('WHATSAPP_PROFILE_LIMPEZA: SUCCESS')}
