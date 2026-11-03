import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import ts from 'typescript';import {PGlite} from '@electric-sql/pglite';
function load(file,mocks={}){const r=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},reportDiagnostics:true});assert.equal(r.diagnostics.length,0);const exports={};vm.runInNewContext(r.outputText,{exports,Response,process,console,Buffer,require:name=>{assert.ok(name in mocks,name);return mocks[name];}});return exports;}
let html='';const renderer=load('lib/orcamento-pdf-renderer.ts',{
 '@/lib/quote-total':{quoteTotal:()=>({liquido:100})},'@/lib/company-logo':{COMPANY_LOGO_DATA_URI:''},'@/lib/phone':{formatPhone:v=>v},'@/lib/orcamento-filename':{nomeArquivoOrcamento:()=> '#3100 - Time.pdf'},
 'puppeteer-core':{launch:async()=>({newPage:async()=>({setContent:async h=>{html=h},pdf:async()=>new Uint8Array([37,80,68,70])}),close:async()=>{}})}
});
const pg=new PGlite();await pg.exec(`CREATE TABLE processos(id int PRIMARY KEY);CREATE TABLE pagamentos(id int,processo_id int,valor numeric,criado_em timestamptz);INSERT INTO processos VALUES(1);`);
const source=fs.readFileSync('app/api/orcamentos/[id]/pdf/route.ts','utf8');const fragment=source.match(/\(SELECT MAX\(pg.criado_em\)[\s\S]*?AS data_pagamento_confirmado/)[0];
assert.ok(fs.readFileSync('lib/whatsapp-orcamento-pdf-send.ts','utf8').includes(fragment));
const date=async()=>(await pg.query('SELECT '+fragment+' FROM processos p WHERE p.id=1')).rows[0].data_pagamento_confirmado;
const render=async()=>{const r=await renderer.renderizarOrcamentoPdf({numero:3100,fase:'VENDA',data_criacao:'2026-10-20T12:00Z',data_pagamento_confirmado:await date(),valor_total:100},{rows:[]},{rows:[]},{rows:[]});assert.equal(r.status,200);return html.match(/class="budget-date">([^<]+)/)[1];};
assert.equal(await render(),'20/10/2026');
await pg.exec(`INSERT INTO pagamentos VALUES(1,1,60,'2026-11-03T16:00Z');`);assert.equal(await render(),'03/11/2026');
await pg.exec(`INSERT INTO pagamentos VALUES(2,1,40,'2026-11-05T01:00Z');`);assert.equal(await render(),'04/11/2026'); // Bahia, not UTC.
await pg.exec(`INSERT INTO pagamentos VALUES(3,1,0,'2026-11-06T12:00Z');`);assert.equal(await render(),'04/11/2026');
await pg.exec(`DELETE FROM pagamentos WHERE id=2;`);assert.equal(await render(),'03/11/2026');
await pg.exec(`DELETE FROM pagamentos;`);assert.equal(await render(),'20/10/2026');
const {diasGradeMensal}=load('lib/calendar-month.ts');const dias=diasGradeMensal(new Date(2026,10,3));
assert.equal(dias.length,42);assert.equal(dias[0].getDate(),26);assert.equal(dias[0].getMonth(),9);assert.equal(dias.at(-1).getDate(),6);assert.equal(dias.at(-1).getMonth(),11);
for(let i=0;i<42;i++){assert.equal(dias[i].getDay(),(i+1)%7);if(i)assert.equal((dias[i]-dias[i-1])/86400000,1);}
assert.ok(dias.some(d=>d.getMonth()===9&&d.getDate()===29));assert.ok(dias.some(d=>d.getMonth()===9&&d.getDate()===30));
assert.equal(diasGradeMensal(new Date(2027,1,1)).length,28);
const ui=fs.readFileSync('app/calendario/page.tsx','utf8');assert.ok(!ui.includes('calendar-overdue'));assert.ok(ui.includes('const inicio=dias[0]'));assert.ok(ui.includes('fim.setDate(fim.getDate()+1)'));
const compiled=ts.transpileModule(ui,{fileName:'page.tsx',compilerOptions:{jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});assert.equal(compiled.diagnostics.length,0);
await pg.close();console.log('OK: datas de pagamento, último recebimento positivo, exclusão, fuso Bahia, data original sem pagamento e eventos de outubro na grade de novembro.');
