import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
const root=process.env.REPOSICAO_SOURCE_ROOT||new URL(fs.existsSync(new URL('./whatsapp-ai.ts',import.meta.url))?'.':'..',import.meta.url).pathname;
const get=n=>fs.readFileSync(fs.existsSync(root+n)?root+n:root+(n==='webhook.ts'?'app/api/whatsapp/webhook/route.ts':'lib/'+n),'utf8');
function load(name,mocks,names,extra={}){
 const source=stripTypeScriptTypes(get(name)).replace(/import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?/g,(_,n,p)=>'const {'+n+'}=require('+JSON.stringify(p)+');').replace(/export\s+/g,'');
 const exports={};vm.runInNewContext(source+'\nObject.assign(exports,{'+names.join(',')+'});',{exports,require:p=>{assert.ok(p in mocks,p);return mocks[p]},console,process:{env:{OPENAI_API_KEY:'fixture',OPENAI_MODEL:'fixture'}},...extra});return exports;
}
let rows=[],queries=0;const db={query:async(sql,args)=>{queries++;assert.match(sql,/cliente_id=\$1/);assert.match(sql,/ativo=true/);assert.match(sql,/fase='VENDA'/);assert.equal(args[0],'cliente-1');return {rows:rows.filter(x=>!args[1]||String(x.numero)===args[1])}}};
const lookup=load('whatsapp-reposicao-lookup.ts',{'@/lib/db':{db}},['localizarPedidoReposicao','selecionarPedidoReposicao']);
rows=[{id:'antigo',numero:3000,equipe_empresa:'Baba do Vieira'},{id:'novo',numero:4000,equipe_empresa:'Outra equipe'}];
let count=0;async function test(name,fn){await fn();count++;console.log('OK',name)}
await test('número seleciona pedido antigo',async()=>assert.equal((await lookup.localizarPedidoReposicao('cliente-1',{numero_pedido_anterior:'#3000'})).venda.id,'antigo'));
await test('equipe seleciona pedido antigo',async()=>assert.equal((await lookup.localizarPedidoReposicao('cliente-1',{equipe_empresa:' BÁBA DO VIEIRA '})).venda.id,'antigo'));
await test('número inexistente não recorre à última venda',async()=>assert.equal((await lookup.localizarPedidoReposicao('cliente-1',{numero_pedido_anterior:9999})).status,'NAO_ENCONTRADO'));
await test('equipe inexistente',async()=>assert.equal((await lookup.localizarPedidoReposicao('cliente-1',{equipe_empresa:'Inexistente'})).status,'NAO_ENCONTRADO'));
await test('restrições contraditórias',async()=>assert.equal((await lookup.localizarPedidoReposicao('cliente-1',{numero_pedido_anterior:3000,equipe_empresa:'Outra equipe'})).status,'NAO_ENCONTRADO'));
await test('sem referência não consulta nem escolhe última',async()=>{queries=0;assert.equal((await lookup.localizarPedidoReposicao('cliente-1',{})).status,'IDENTIFICAR');assert.equal(queries,0)});
await test('cliente ausente não consulta',async()=>{queries=0;assert.equal((await lookup.localizarPedidoReposicao(null,{numero_pedido_anterior:3000})).venda,null);assert.equal(queries,0)});
await test('número inválido não consulta',async()=>{queries=0;assert.equal((await lookup.localizarPedidoReposicao('cliente-1',{numero_pedido_anterior:'3000 OR 1=1'})).venda,null);assert.equal(queries,0)});
await test('equipe ambígua não escolhe',async()=>assert.equal(lookup.selecionarPedidoReposicao([...rows,{...rows[0],id:'outro',numero:3001}],{equipe_empresa:'Baba do Vieira'}).status,'AMBIGUO'));
await test('número resolve equipe ambígua',async()=>assert.equal(lookup.selecionarPedidoReposicao([...rows,{...rows[0],id:'outro',numero:3001}],{equipe_empresa:'Baba do Vieira',numero_pedido_anterior:3000}).venda.id,'antigo'));
const graph={disponivel:true,nodes:[{id:'reposicao-nao-localizada',text:'NÃO LOCALIZADO PUBLICADO'},{id:'pedir-identificacao-reposicao',text:'IDENTIFICAR PUBLICADO'},{id:'perguntar-itens-reposicao',text:'ITENS PUBLICADOS'}],edges:[]};
let parsed={resposta:'suposição do modelo',resumo:'',dados_coletados:{},solicitou_reposicao:true,entendimento_confiavel:true};
const aiDb={query:async(sql)=>{
 if(sql.includes('FROM whatsapp_threads'))return {rowCount:1,rows:[{cliente_id:'cliente-1',modo_atendimento:'IA',dados_coletados:{}}]};
 if(sql.includes('FROM whatsapp_thread_mensagens'))return {rows:[{direcao:'ENTRADA',texto:'reposicao'}]};
 if(sql.includes('FROM produtos'))return {rows:[]};throw Error(sql);
}};
const consumo=load('whatsapp-ai-usage.ts',{},['consultarOpenAiMedido'],{fetch:async()=>({status:200,ok:true,json:async()=>({output_text:JSON.stringify(parsed)})})});
const ai=load('whatsapp-ai.ts',{'@/lib/whatsapp-ai-usage':consumo,'@/lib/db':{db:aiDb},'@/lib/whatsapp-reposicao-lookup':lookup,'@/lib/ensure-whatsapp-inbox-schema':{ensureWhatsappInboxSchema:async()=>{}},'@/lib/whatsapp-flow-runtime':{obterFluxoPublicadoParaIA:async()=>graph},'@/lib/whatsapp-auto-reply':{obterHorarioOficial:async()=>null},'@/lib/whatsapp-ai-authorization':{verificarAutorizacaoGeracao:()=>({permitido:true})}},['processarMensagemIA'],{fetch:async()=>({ok:true,json:async()=>({output_text:JSON.stringify(parsed)})})});
await test('IA sem referência usa identificação publicada e bloqueia orçamento',async()=>{const r=await ai.processarMensagemIA('t','reposicao');assert.equal(r.resposta,'IDENTIFICAR PUBLICADO');assert.equal(r.orcamento_confirmado,false)});
await test('IA não encontrado segue mensagem publicada e fila humana',async()=>{parsed.dados_coletados={numero_pedido_anterior:9999};const r=await ai.processarMensagemIA('t','reposicao');assert.equal(r.resposta,'NÃO LOCALIZADO PUBLICADO');assert.equal(r.precisa_humano,true);assert.equal(r.orcamento_confirmado,false)});
await test('IA encontrado pede itens publicados',async()=>{parsed.dados_coletados={numero_pedido_anterior:3000};const r=await ai.processarMensagemIA('t','reposicao');assert.equal(r.resposta,'ITENS PUBLICADOS');assert.equal(r.dados_coletados.pedido_anterior_localizado,3000)});
await test('orçamento comum preservado',async()=>{parsed={...parsed,solicitou_reposicao:false};const r=await ai.processarMensagemIA('t','novo');assert.equal(r.resposta,'suposição do modelo');assert.equal(r.orcamento_confirmado,true)});
let writeAttempts=0;
const stop=Error('STOP_BEFORE_WRITE');
const commercialDb={query:async(sql,args)=>{
 if(sql.includes('FROM whatsapp_threads')||sql.includes('FROM clientes'))return {rows:[{}]};
 if(sql.includes("fase='VENDA'"))return db.query(sql,args);
 if(!/^\s*SELECT/.test(sql)){writeAttempts++;throw stop;}throw Error(sql);
}};
const customer=load('whatsapp-customer-flow.ts',{'@/lib/db':{db:commercialDb},'@/lib/whatsapp-reposicao-lookup':lookup,'@/lib/whatsapp-label-flow':{definirEtiquetaEtapaWhatsapp:async()=>{}},'@/lib/commercial-name':{nomeOuNull:v=>String(v||'').trim()||null,normalizarNomeCadastro:v=>String(v||'').trim()}},['criarOuAtualizarOrcamentoWhatsapp']);
const args={threadId:'t',clienteId:'cliente-1',solicitouOrcamento:true,solicitouReposicao:true,dados:{nome_cliente:'Cliente Teste',numero_pedido_anterior:9999,itens_orcamento:[{descricao:'Colete',quantidade:2}]}};
await test('criação não grava reposição sem pedido correspondente',async()=>{assert.equal(await customer.criarOuAtualizarOrcamentoWhatsapp(args),null);assert.equal(writeAttempts,0)});
await test('criação não escolhe última venda sem referências',async()=>{assert.equal(await customer.criarOuAtualizarOrcamentoWhatsapp({...args,dados:{...args.dados,numero_pedido_anterior:undefined}}),null);assert.equal(writeAttempts,0)});
await test('criação aceita referência segura e chega à gravação',async()=>{await assert.rejects(()=>customer.criarOuAtualizarOrcamentoWhatsapp({...args,dados:{...args.dados,numero_pedido_anterior:3000}}),e=>e===stop);assert.equal(writeAttempts,1)});
const webhook=get('webhook.ts');
await test('encaminhamento mantém mensagem publicada e etiqueta humana',()=>{assert.match(webhook,/if\(reposicaoNaoLocalizada\)\{\s*await marcarEtiquetaHumanizadaWhatsapp\(thread.id\);\s*respostaFinal=ai.resposta/);assert.match(webhook,/if\(ai.precisa_humano&&!reposicaoNaoLocalizada\)/)});
for(const name of ['whatsapp-customer-flow.ts','webhook.ts'])stripTypeScriptTypes(get(name));
console.log(JSON.stringify({passed:count,openAI:0,whatsapp:0,database:'mock'}));
