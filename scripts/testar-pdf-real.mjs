import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import vm from 'node:vm';
import ts from 'typescript';
import puppeteer from 'puppeteer-core';
assert.equal(process.env.CI,'true');assert.equal(process.env.GITHUB_ACTIONS,'true');
const chrome=process.env.CHROME_PATH||'/usr/bin/google-chrome';await fs.access(chrome);
const root=await fs.mkdtemp(path.join(tmpdir(),'fdc-pdf-'));let rendered=null,launches=0,passed=0,external=0;
const compile=(file,deps={})=>{const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{exports,Date,Response,setTimeout,clearTimeout,process:{env:{CHROME_PATH:chrome}},require(name){assert.ok(Object.hasOwn(deps,name),name);return deps[name]}},{filename:file});return exports};
const browserFactory={async launch(options){launches++;const browser=await puppeteer.launch(options);return {async newPage(){const page=await browser.newPage();await page.setRequestInterception(true);page.on('request',request=>{if(/^(data:|about:)/.test(request.url()))request.continue();else{external++;request.abort()}});return {setContent:(...args)=>page.setContent(...args),async pdf(options){rendered=await page.evaluate(()=>({total:document.querySelector('.summary-right > div:last-child > span:last-child').innerText,text:document.body.innerText,injected:window.ciInjected??null}));return page.pdf(options)}}},close:()=>browser.close()}}};
const {renderizarOrcamentoPdf}=compile('lib/orcamento-pdf-renderer.ts',{'@/lib/payment-methods':compile('lib/payment-methods.ts'),'@/lib/company-logo':compile('lib/company-logo.ts'),'@/lib/phone':compile('lib/phone.ts'),'@/lib/quote-total':compile('lib/quote-total.ts'),'@/lib/orcamento-filename':compile('lib/orcamento-filename.ts'),'puppeteer-core':{default:browserFactory}});
try{
 for(const [name,stored,discount,itemDiscount,expected] of [['Sem desconto',100,0,0,100],['Desconto geral líquido sem duplicar',90,10,0,90],['Compatibilidade com total legado',100,10,0,90],['Desconto de item e geral',85,5,10,85]]){
  const o={numero:3000,valor_total:stored,desconto_total:discount,cliente_nome:'Cliente fictício CI',equipe_empresa:'Equipe CI',observacoes:'<script>window.ciInjected=1</script>'};
  const response=await renderizarOrcamentoPdf(o,{rows:[{produto_nome:'Produto fictício',quantidade:1,valor_unitario:100,desconto:itemDiscount,subtotal:100-itemDiscount,unidade:'UN'}]},{rows:[]},{rows:[]});
  assert.equal(response.headers.get('content-type'),'application/pdf');assert.equal(response.headers.get('cache-control'),'no-store');const bytes=Buffer.from(await response.arrayBuffer());assert.equal(bytes.subarray(0,5).toString(),'%PDF-');assert.ok(bytes.length>1000);await fs.writeFile(path.join(root,'fixture-'+passed+'.pdf'),bytes);
  const line=rendered.total;assert.equal(line.replace(/\s/g,''),expected.toLocaleString('pt-BR',{style:'currency',currency:'BRL'}).replace(/\s/g,''),name);assert.equal(rendered.injected,null);assert.ok(rendered.text.includes('<script>window.ciInjected=1</script>'));passed++;console.log('OK_PDF_REAL:',name);
 }
 const decimal=await renderizarOrcamentoPdf({numero:3002,valor_total:0.3,desconto_total:0},{rows:[{produto_nome:'Decimal A',quantidade:1,valor_unitario:0.1,subtotal:0.1},{produto_nome:'Decimal B',quantidade:1,valor_unitario:0.2,subtotal:0.2}]},{rows:[]},{rows:[]});assert.equal(decimal.headers.get('content-type'),'application/pdf');assert.equal(Buffer.from(await decimal.arrayBuffer()).subarray(0,5).toString(),'%PDF-');assert.equal(rendered.total.replace(/\s/g,''),'R$0,30');passed++;console.log('OK_PDF_REAL: centavos somados sem erro de ponto flutuante');
 for(const [dias,texto] of [[3,'3 dias úteis'],[15,'15 dias úteis'],[1,'1 dia útil'],[undefined,'10 dias úteis']]){
 const response=await renderizarOrcamentoPdf({numero:3003,valor_total:100,prazo_dias_uteis:dias},{rows:[{quantidade:1,valor_unitario:100,subtotal:100}]},{rows:[{prazo_entrega_dias_uteis:99}]},{rows:[]});
 assert.equal(response.headers.get('content-type'),'application/pdf');await response.arrayBuffer();assert.ok(rendered.text.includes(texto+' a partir da aprovação do layout.'),texto);passed++;console.log('OK_PDF_REAL: prazo do pedido',texto);
 }
 const before=launches;const invalid=await renderizarOrcamentoPdf({numero:3001,valor_total:80,desconto_total:10},{rows:[{quantidade:1,valor_unitario:100,subtotal:100}]},{rows:[]},{rows:[]});assert.equal(invalid.status,409);assert.match((await invalid.json()).erro,/diverge/);assert.equal(launches,before);passed++;console.log('OK_PDF_REAL: total divergente rejeitado antes de abrir Chromium');assert.equal(external,0);console.log('PDF_CHROMIUM_REAL:',passed,'cenários aprovados; arquivos PDF reais, sem acesso externo; revisão visual não realizada');
}finally{await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.access(root));console.log('PDF_REAL_LIMPEZA: SUCCESS')}
