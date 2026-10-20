import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
const root=process.env.CATALOGO_SOURCE_ROOT||new URL(fs.existsSync(new URL('./webhook.ts',import.meta.url))?'.':'..',import.meta.url).pathname;
const file=n=>fs.readFileSync(root+(fs.existsSync(root+n)?n:n==='webhook.ts'?'app/api/whatsapp/webhook/route.ts':'lib/'+n),'utf8');
const source=stripTypeScriptTypes(file('whatsapp-catalog-published-continuation.ts')).replace(/export /g,'');
const exports={};vm.runInNewContext(source+'\nexports.resolve=continuacaoCatalogoPublicado;',{exports});
const resolve=exports.resolve;
const cats=['CAMISA','COLETE','SHORT','ABADA'],ids=['camisas','coletes','shorts','abadas'];
const graph={disponivel:true,nodes:cats.map((c,i)=>({id:'pos-catalogo-'+ids[i],type:'ai',text:'Texto publicado '+c,choices:['Solicitar orçamento','Tirar dúvida']}))};
let passed=0;async function test(name,fn){await fn();console.log('OK',name);passed++}
for(const c of cats)await test('texto e opções publicados '+c,()=>assert.equal(resolve(graph,[c],1),'Texto publicado '+c+'\n\nSolicitar orçamento\nTirar dúvida'));
await test('não continua sem mídia confirmada',()=>assert.equal(resolve(graph,['COLETE'],0),null));
await test('não inventa texto sem publicado',()=>assert.equal(resolve({...graph,disponivel:false},['COLETE'],1),null));
await test('categoria desconhecida bloqueia continuação',()=>assert.equal(resolve(graph,['DESCONHECIDA'],1),null));
await test('múltiplas categorias preservam textos e opções sem duplicação',()=>assert.equal(resolve(graph,['CAMISA','COLETE','CAMISA'],2),'Texto publicado CAMISA\n\nTexto publicado COLETE\n\nSolicitar orçamento\nTirar dúvida'));
await test('bloco ausente bloqueia',()=>assert.equal(resolve({...graph,nodes:[]},['COLETE'],1),null));
const webhook=file('webhook.ts');
const a=webhook.indexOf('        const fluxoCatalogoPublicado=');const b=webhook.indexOf('\n        return;\n      }',a);
assert.ok(a>0&&b>a);
const snippet=stripTypeScriptTypes('async function run(){'+webhook.slice(a,b)+'}');
async function execute(enviadas,confirmado,flow=graph){
 const events=[];const sandbox={obterFluxoPublicadoParaIA:async()=>flow,continuacaoCatalogoPublicado:resolve,categorias:['COLETE'],enviados:{enviadas},personalizarTextoDoFluxo:t=>t,nomeFinal:null,waId:'fixture',phoneNumberId:null,thread:{id:'fixture'},enviarTextoWhatsapp:async(...args)=>{events.push({kind:'send',text:args[1]});return confirmado?{messages:[{id:'fixture-id'}]}:{blocked:true}},db:{query:async(sql,args)=>{events.push({kind:'db',sql,args});return {rows:[]}}}};
 vm.createContext(sandbox);vm.runInContext(snippet,sandbox);await sandbox.run();return events;
}
await test('envio e gravação da continuação antes de concluir etapa',async()=>{const e=await execute(1,true);assert.equal(e[0].kind,'send');assert.ok(e[1].sql.includes('INSERT INTO whatsapp_thread_mensagens'));assert.ok(e.at(-1).sql.includes("'{fluxo_catalogo_anuncio}'"));assert.equal(e.at(-1).args.length,2)});
await test('envio bloqueado mantém etapa aberta e registra problema',async()=>{const e=await execute(1,false);assert.equal(e.filter(x=>x.sql?.includes('INSERT')).length,0);assert.ok(e.at(-1).sql.includes('erro_ia'));assert.ok(!e.some(x=>x.sql?.includes("'{fluxo_catalogo_anuncio}'")))});
await test('zero mídias não anuncia catálogo nem encerra',async()=>{const e=await execute(0,true);assert.ok(!e.some(x=>x.kind==='send'));assert.ok(e.at(-1).sql.includes('erro_ia'))});
await test('fluxo indisponível não usa texto improvisado',async()=>{const e=await execute(1,true,{disponivel:false,nodes:[]});assert.ok(!e.some(x=>x.kind==='send'))});
console.log(JSON.stringify({passed,openAI:0,whatsapp:0,database:'mock'}));
