import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {PGlite} from '@electric-sql/pglite';

const db=new PGlite();
await db.exec(`CREATE TABLE vendedores(id uuid PRIMARY KEY,nome text,ativo boolean);
CREATE TABLE clientes(id uuid PRIMARY KEY,nome text,foto_url text,equipe_empresa text);
CREATE TABLE processos(id uuid PRIMARY KEY,numero int,fase text,equipe_empresa text,status text,status_financeiro text);
CREATE TABLE whatsapp_threads(id uuid PRIMARY KEY,wa_id text,nome text,cliente_id uuid,processo_id uuid,responsavel_id uuid,
  ativo boolean DEFAULT true,nao_lidas int DEFAULT 0,modo_atendimento text DEFAULT 'AGUARDANDO',
  ultima_mensagem_em timestamptz,criado_em timestamptz DEFAULT now(),atualizado_em timestamptz DEFAULT now());
CREATE TABLE whatsapp_etiquetas(id uuid PRIMARY KEY,nome text,cor text,ativo boolean);
CREATE TABLE whatsapp_thread_etiquetas(thread_id uuid,etiqueta_id uuid);`);
const schema=fs.readFileSync('lib/ensure-whatsapp-inbox-schema.ts','utf8');
const migration=schema.match(/ALTER TABLE whatsapp_threads ADD COLUMN IF NOT EXISTS aba_atendimento[\s\S]*?;/)[0];
await db.exec(migration);await db.exec(migration);
const seller='11111111-1111-1111-1111-111111111111',other='22222222-2222-2222-2222-222222222222';
const thread='33333333-3333-3333-3333-333333333333';
await db.query(`INSERT INTO vendedores VALUES($1,'Tainá',true),($2,'Geovanna',true)`,[seller,other]);
await db.query(`INSERT INTO whatsapp_threads(id,wa_id,nome,responsavel_id,nao_lidas) VALUES($1,'5571000000000','Cliente', $2,3)`,[thread,seller]);
let session={userId:other};
function load(path,mocks){
  const input=fs.readFileSync(path,'utf8');
  const result=ts.transpileModule(input,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true},reportDiagnostics:true,fileName:path});
  assert.equal((result.diagnostics||[]).length,0,path);
  const exports={};vm.runInNewContext(result.outputText,{exports,require:id=>{assert.ok(id in mocks,id);return mocks[id]},Response,Request,URL,process,console,Buffer});return exports;
}
const noop=async()=>{};
const mocks={
  '@/lib/db':{db:{query:async(...args)=>{const r=await db.query(...args);return {...r,rowCount:r.affectedRows??r.rows.length};}}},'@/lib/auth':{getSession:async()=>session},
  '@/lib/ensure-whatsapp-inbox-schema':{ensureWhatsappInboxSchema:noop},
  '@/lib/ensure-client-photo-schema':{ensureClientPhotoSchema:noop},
  '@/lib/ensure-commercial-names':{ensureCommercialNamesNormalized:noop},
  '@/lib/whatsapp-ownership':{ensureWhatsappOwnershipSchema:noop,validarFiltroResponsavel:v=>v},
  '@/lib/vendedor-comercial':{vendedorComercialSql:()=> 'true'},
  '@/lib/whatsapp-reconcile':{reconciliarWhatsappOperacao:noop},
  '@/lib/whatsapp-recovery':{mapearConversasParadasPorFluxoAntigo:noop,recuperarConversasParadasPorFluxoAntigo:noop,auditarProcessoWhatsapp3000:noop},
  'next/server':{after:()=>{}}
};
const {PATCH}=load('app/api/whatsapp/conversas/[id]/aba/route.ts',mocks);
const {GET}=load('app/api/whatsapp/conversas/route.ts',mocks);
const ctx={params:Promise.resolve({id:thread})};
const move=(aba_atendimento,c=ctx)=>PATCH(new Request('http://localhost',{method:'PATCH',body:JSON.stringify({aba_atendimento})}),c);
const list=async(query='')=>(await GET(new Request('http://localhost?responsavel=todos&'+query))).json();
assert.equal((await list()).conversas[0].aba_atendimento,'ORCAMENTOS');
assert.equal((await move('ANDAMENTO')).status,200); // Não é o responsável, mas pode organizar.
assert.equal((await list()).conversas.length,0);
assert.equal((await list('aba=TODAS&busca=5571000000000')).conversas[0].aba_atendimento,'ANDAMENTO');
let andamento=await list('aba=ANDAMENTO');
assert.equal(andamento.conversas.length,1);assert.equal(andamento.contagem.nao_lidas,1);
assert.equal(andamento.vendedores.find(v=>v.id===seller).nao_lidas,1);
assert.equal((await list()).vendedores.find(v=>v.id===seller).nao_lidas,0);
assert.equal(andamento.conversas[0].responsavel_id,seller);
assert.equal(andamento.conversas[0].modo_atendimento,'AGUARDANDO');
assert.equal(andamento.conversas[0].nao_lidas,3);
// Atualização de mensagem não altera a classificação manual.
await db.query('UPDATE whatsapp_threads SET ultima_mensagem_em=now(),nao_lidas=4 WHERE id=$1',[thread]);
session={userId:seller};assert.equal((await list('aba=ANDAMENTO')).conversas[0].aba_atendimento,'ANDAMENTO');
assert.equal((await move('ORCAMENTOS')).status,200);
assert.equal((await list()).conversas[0].aba_atendimento,'ORCAMENTOS');
assert.equal((await move('INVALIDA')).status,400);
assert.equal((await move('ANDAMENTO',{params:Promise.resolve({id:'invalid'})})).status,400);
assert.equal((await move('ANDAMENTO',{params:Promise.resolve({id:'99999999-9999-9999-9999-999999999999'})})).status,404);
session=null;assert.equal((await move('ANDAMENTO')).status,401);
session={userId:other};
await db.exec(`INSERT INTO whatsapp_threads(id,wa_id,nome) SELECT md5(i::text)::uuid,i::text,'Novo '||i FROM generate_series(1,55) i;`);
assert.equal((await list()).conversas.length,50);assert.equal((await list()).temMais,true);
assert.equal((await list('pagina=2')).conversas.length,6);
assert.equal((await list('paginas=2')).conversas.length,56);
assert.equal((await list('aba=ANDAMENTO&paginas=2')).conversas.length,0);

let html='';
const renderer=load('lib/orcamento-pdf-renderer.ts',{
  '@/lib/quote-total':{quoteTotal:()=>({liquido:0})},
  '@/lib/company-logo':{COMPANY_LOGO_DATA_URI:''},'@/lib/phone':{formatPhone:v=>v},
  '@/lib/orcamento-filename':{nomeArquivoOrcamento:o=>'#'+o.numero+' - Equipe.pdf'},
  'puppeteer-core':{launch:async()=>({newPage:async()=>({setContent:async h=>{html=h},pdf:async()=>new Uint8Array([37,80,68,70])}),close:noop})}
});
const render=async (fase,reposicao=false)=>{const r=await renderer.renderizarOrcamentoPdf({numero:3056,fase,reposicao,valor_total:0},{rows:[]},{rows:[]},{rows:[]});return {html,filename:r.headers.get('Content-Disposition')};};
const quote=await render('ORCAMENTO'),order=await render('VENDA');
assert.match(quote.html,/ORÇAMENTO Nº 3056/);assert.match(order.html,/PEDIDO Nº 3056/);
assert.match(order.html,/Pedido emitido pelo sistema/);assert.equal(quote.filename,order.filename);
assert.equal(quote.html.replace('ORÇAMENTO Nº','PEDIDO Nº').replace('Orçamento emitido','Pedido emitido'),order.html);
assert.match((await render(undefined)).html,/ORÇAMENTO Nº 3056/);
assert.match(fs.readFileSync('app/api/orcamentos/[id]/pdf/route.ts','utf8'),/p.numero,p.fase,/);
const reposicaoOrcamento=await render('ORCAMENTO',true),reposicaoVenda=await render('VENDA',true);
assert.match(reposicaoOrcamento.html,/REPOSIÇÃO Nº 3056/);assert.match(reposicaoVenda.html,/REPOSIÇÃO Nº 3056/);
assert.match(reposicaoVenda.html,/Reposição emitida pelo sistema/);assert.equal(reposicaoVenda.filename,order.filename);
await db.close();console.log('Abas manuais, acesso de dois vendedores, contagens, paginação e título do PDF aprovados. Nenhuma mensagem enviada; nenhum dado de produção alterado.');
