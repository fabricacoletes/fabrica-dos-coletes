import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

let active=0, maximum=0, launches=0, closes=0, failLaunch=false, failPage=false, failClose=false;
const factory={async launch(options){
  launches++;
  assert.ok(options.args.includes('--renderer-process-limit=2'));
  if(failLaunch)throw new Error('pthread_create: Resource temporarily unavailable');
  active++;maximum=Math.max(maximum,active);
  return {async newPage(){if(failPage)throw new Error('render failure');return {async setContent(){await new Promise(r=>setTimeout(r,5))},async pdf(){return new Uint8Array(Buffer.from('%PDF-fixture'))},async screenshot(){return new Uint8Array([1,2,3])}}},async close(){closes++;active--;if(failClose)throw new Error('close failure')}};
}};
function compile(file,deps={}){const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Response,Date,setTimeout,clearTimeout,process:{env:{}},console:{error(){}},require(name){assert.ok(Object.hasOwn(deps,name),name);return deps[name]}},{filename:file});return exports;}
const {renderizarOrcamentoPdf:render,fecharNavegadorPdf}=compile('lib/orcamento-pdf-renderer.ts',{
  '@/lib/payment-methods':{nomeFormaPagamento:x=>x},'@/lib/quote-total':{quoteTotal:()=>({liquido:10})},'@/lib/company-logo':{COMPANY_LOGO_DATA_URI:''},'@/lib/phone':{formatPhone:x=>x},'@/lib/orcamento-filename':{nomeArquivoOrcamento:()=> 'teste.pdf'},'puppeteer-core':{default:factory}
});
const call=(format='pdf')=>render({numero:1,valor_total:10},{rows:[{quantidade:1,valor_unitario:10,subtotal:10}]},{rows:[]},{rows:[]},format);
const responses=await Promise.all(Array.from({length:8},()=>call()));
assert.equal(responses.filter(r=>r.status===200).length,4);
assert.equal(responses.filter(r=>r.status===503).length,4);
assert.equal(maximum,1,'requests serialize Chromium launch');
assert.equal(launches,4);assert.equal(closes,4);assert.equal(active,0);
for(const response of responses.filter(r=>r.status===503))assert.equal(response.headers.get('retry-after'),'5');
failLaunch=true;assert.equal((await call()).status,503);failLaunch=false;
assert.equal((await call()).status,200,'launch failure releases queue');
failPage=true;assert.equal((await call()).status,503);failPage=false;
assert.equal(active,0,'render failure closes browser');
failClose=true;assert.equal((await call()).status,200);failClose=false;
assert.equal((await call('png')).headers.get('content-type'),'image/png','close failure releases queue');
assert.equal(active,0);assert.equal(closes,launches-1);
let killed=0;
await fecharNavegadorPdf({close:()=>new Promise(()=>{}),process:()=>({kill(signal){assert.equal(signal,'SIGKILL');killed++}})},5);
assert.equal(killed,1,'hung close kills only owned browser');
await fecharNavegadorPdf({close:async()=>{throw new Error('failed close')},process:()=>({kill(){killed++}})});
assert.equal(killed,2,'failed close kills owned browser');
console.log('PDF: concorrência limitada, fila com limite, falhas de início/renderização/fechamento e PNG aprovados. Sem rede ou banco real.');
