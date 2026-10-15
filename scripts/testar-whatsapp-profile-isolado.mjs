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
const mockedPuppeteer={launch:async()=>{throw Error('Chromium nao deve iniciar durante consulta sem pareamento')}};
const moduleExports={};
const requireMock=name=>{
 if(name==='fs')return fs;
 if(name==='path')return path;
 if(name==='puppeteer-core')return mockedPuppeteer;
 if(name==='qrcode')return {toBuffer:async()=>Buffer.from('QR')};
 throw Error('Import inesperado '+name);
};
vm.runInNewContext(ts.transpileModule(readFileSync('lib/whatsapp-profile-local.ts','utf8'),{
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
 console.log('WHATSAPP_PROFILE_ISOLADO: 5 verificacoes aprovadas; sem Chromium, rede ou sessao real');
}finally{await rm(dir,{recursive:true,force:true});console.log('WHATSAPP_PROFILE_LIMPEZA: SUCCESS')}
