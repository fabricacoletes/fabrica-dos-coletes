import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {stripTypeScriptTypes,createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const rules=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(fs.readFileSync('lib/public-quote-rules.ts','utf8'))).toString('base64'));
const produto={id:'produto',nome:'Camisa dupla face',preco:90,ativo:true,automacao_ativa:true,uso_interno:false,unidade:'UND',tamanho:'TAMANHO P AO GG'};
let req,thread,sends,creates,queries,lost,labels;
function reset(){req={id:'a'.repeat(48),status:'AGUARDANDO_CONTATO',telefone:'5571999999999',criado_em:new Date(),pedido:rules.validarPedidoLink({telefone:'71999999999',nome:'Cliente Teste',itens:[{produto_id:'produto',quantidade:12}]},[produto])};thread={id:'thread',wa_id:'5571999999999',cliente_id:'client',processo_id:'OLD',modo_atendimento:'HUMANO'};sends=0;creates=0;queries=[];lost=false;labels=0;}
reset();
async function query(sql,args=[]){queries.push(sql);
 if(sql.includes('pg_try_advisory_xact_lock'))return {rows:[{ok:true}]};
 if(sql.startsWith('SELECT * FROM public_quote_requests'))return {rows:[req]};
 if(sql.startsWith('SELECT t.* FROM whatsapp_threads'))return {rows:thread?[thread]:[]};
 if(sql.startsWith('SELECT p.id,p.nome'))return {rows:[produto]};
 if(sql.startsWith('INSERT INTO processos')){creates++;return {rows:[{id:'NEW',numero:'8000',valor_total:1080}]};}
 if(sql.startsWith('UPDATE public_quote_requests SET processo_id')){req.status='GERANDO';return {rows:[]};}
 if(sql.includes("SET status='ENVIANDO'")){req.status='ENVIANDO';return {rows:[{id:req.id}],rowCount:1};}
 if(sql.includes("SET status='ENVIADO'")){req.status='ENVIADO';return {rows:[]};}
 if(sql.includes("SET status='REVISAR'")&&['GERANDO','ENVIANDO'].includes(req.status)){req.status='REVISAR';return {rows:[]};}
 if(sql.startsWith('SELECT whatsapp FROM empresa'))return {rows:[{whatsapp:'71983038189'}]};
 if(sql.startsWith('SELECT pi.*'))return {rows:[{produto_id:'produto',quantidade:12,valor_unitario:90,subtotal:1080}]};
 if(sql.startsWith('SELECT nome,whatsapp'))return {rows:[{nome:'Cliente Teste'}]};
 return {rows:[],rowCount:1};
}
const mocks={
 '@/lib/db':{db:{query,connect:async()=>({query,release(){}})}},
 '@/lib/public-quote-rules':rules,
 '@/lib/orcamento-pdf-renderer':{renderizarOrcamentoPdf:async()=>new Response('%PDF-test')},
 '@/lib/orcamento-filename':{nomeArquivoOrcamento:()=> '#8000 - Teste.pdf'},
 '@/lib/meta-whatsapp':{metaWhatsappConfigured:()=>true,enviarDocumentoWhatsapp:async()=>{sends++;assert.equal(req.status,'ENVIANDO');if(lost)throw Error('unknown result');return {messages:[{id:'confirmed'}]};}},
 '@/lib/whatsapp-label-flow':{definirEtiquetaEtapaWhatsapp:async()=>labels++}
};
let code=stripTypeScriptTypes(fs.readFileSync('lib/public-quote.ts','utf8')).replace(/import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"];?/g,(_,n,p)=>'const {'+n+'}=require('+JSON.stringify(p)+');').replace(/export\s+/g,'');
const output={};vm.runInNewContext(code+'\nObject.assign(exports,{continuarPedidoLink,receberPedidoLink,criarTokenLink,validarTokenLink});',{require:p=>mocks[p]||require(p),exports:output,process:{env:{AUTH_SECRET:'isolated-test-key'}},Buffer,Date,Response,console,encodeURIComponent});
let checks=0;const ok=(v,n)=>{assert.ok(v,n);checks++;};
let r=await output.continuarPedidoLink(req.id);ok(r.ok&&sends===1&&creates===1,'one PDF, one new quote');
ok(thread.processo_id==='OLD'&&labels===0&&!queries.some(s=>/SET modo_atendimento|DELETE FROM processo_itens/.test(s)),'old quote and IA OFF preserved');
await output.continuarPedidoLink(req.id);ok(sends===1&&creates===1,'retry idempotent');
reset();thread=null;r=await output.continuarPedidoLink(req.id);ok(r.contatoNecessario&&sends===0&&creates===0,'no customer window: no send or quote');
reset();r=await output.continuarPedidoLink(req.id,{threadId:'OTHER',waId:'5571888888888'});ok(!r.ok&&sends===0&&creates===0,'wrong sender blocked');
reset();lost=true;await assert.rejects(()=>output.continuarPedidoLink(req.id));ok(req.status==='REVISAR'&&sends===1,'uncertain result needs review');
lost=false;await output.continuarPedidoLink(req.id);ok(sends===1&&creates===1,'uncertain send never repeated');
reset();req.criado_em='2020-01-01';await assert.rejects(()=>output.continuarPedidoLink(req.id));ok(sends===0,'expired request');
const token=output.criarTokenLink();ok(output.validarTokenLink(token).length===48,'signed token');assert.throws(()=>output.validarTokenLink(token.slice(0,-1)+(token.endsWith('a')?'b':'a')));checks++;
ok(await output.receberPedidoLink('Olá','thread','5571999999999')===false,'ordinary chat untouched');
console.log(JSON.stringify({passed:checks,realMessages:0,realQuotes:0}));
