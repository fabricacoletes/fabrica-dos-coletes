import fs from "node:fs";import vm from "node:vm";import assert from "node:assert/strict";import {stripTypeScriptTypes} from "node:module";
const load=p=>stripTypeScriptTypes(fs.readFileSync(p,"utf8")).replace(/import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?/g,(_,n,p)=>"const {"+n+"}=mocks["+JSON.stringify(p)+"];").replace(/import puppeteer from "puppeteer-core";/,'const puppeteer=mocks.puppeteer;').replace(/export /g,"");
let prazo=8,session={userId:"user"},writes=0,html="";
const db={query:async(sql,args)=>{if(sql.startsWith("SELECT"))return {rows:[{prazo_entrega_dias_uteis:prazo}]};if(sql.startsWith("UPDATE")){prazo=args[0];writes++;return {rowCount:1}};throw Error(sql)}};
const mocks={"@/lib/db":{db},"@/lib/auth":{getSession:async()=>session},"@/lib/ensure-company-schema":{ensureCompanySchema:async()=>{}},"@/lib/quote-total":{quoteTotal:()=>({liquido:0})},"@/lib/company-logo":{COMPANY_LOGO_DATA_URI:""},"@/lib/phone":{formatPhone:()=>""},"@/lib/orcamento-filename":{nomeArquivoOrcamento:()=>"teste.pdf"},puppeteer:{launch:async()=>({newPage:async()=>({setContent:async h=>{html=h},pdf:async()=>new Uint8Array([37,80,68,70])}),close:async()=>{}})}};
const ctx={mocks,Response,Request,process,console};vm.createContext(ctx);vm.runInContext(load("app/api/configuracoes/prazo-entrega/route.ts")+";this.get=GET;this.put=PUT;",ctx);
async function put(v){return ctx.put(new Request("http://localhost",{method:"PUT",body:JSON.stringify({prazo_entrega_dias_uteis:v})}));}
assert.equal((await (await ctx.get()).json()).prazo_entrega_dias_uteis,8);
for(const x of [0,-1,1.5,366,"8",null])assert.equal((await put(x)).status,400);
assert.equal(writes,0);assert.equal((await put(12)).status,200);assert.equal(prazo,12);
session=null;assert.equal((await put(7)).status,401);assert.equal(prazo,12);session={userId:"user"};
const renderCtx={mocks,Response,process,console};vm.createContext(renderCtx);vm.runInContext(load("lib/orcamento-pdf-renderer.ts")+";this.render=renderizarOrcamentoPdf;",renderCtx);
async function render(value){await renderCtx.render({numero:1,valor_total:0},{rows:[]},{rows:[{prazo_entrega_dias_uteis:value}]},{rows:[]});return html;}
assert.match(await render(12),/12 dias úteis a partir da aprovação do layout/);
assert.match(await render(1),/1 dia útil a partir da aprovação do layout/);
assert.match(await render(undefined),/8 dias úteis a partir da aprovação do layout/);
console.log("Prazo salvo, validação e conteúdo do PDF verificados.");
