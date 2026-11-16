// Local SQL regression: requires typescript and @electric-sql/pglite via NODE_PATH. No external services.
const fs=require('fs'),vm=require('vm'),path=require('path'),assert=require('node:assert/strict'),ts=require('typescript');
const {PGlite}=require('@electric-sql/pglite');
(async()=>{
 const pg=new PGlite(),cache={},storage=new Map();let calls=0,aiMode="ok",lastPayload;
 const uid='00000000-0000-0000-0000-000000000001',other='00000000-0000-0000-0000-000000000002';
 let session={userId:uid,nome:'Teste',usuario:'teste'};
 const query=async(sql,args)=>{if(sql.includes('pg_advisory_xact_lock'))return {rows:[],rowCount:1};const r=!args&&sql.includes(';')?(await pg.exec(sql)).at(-1):await pg.query(sql,args);return {...r,rowCount:r.rows.length||r.affectedRows||0};};
 const client={query,release(){}},db={query,connect:async()=>client};
 const stubs={
 '@/lib/db':{db},'@/lib/auth':{getSession:async()=>session},
 '@/lib/private-file-storage':{writeStoredFile:async(p,b)=>storage.set(p,b),readStoredFile:async p=>storage.get(p)},
 '@/lib/whatsapp-ai-usage':{consultarOpenAiMedido:async(_o,_m,_u,init)=>{calls++;lastPayload=JSON.parse(init.body);if(aiMode==='fail')throw Error('provider secret must not escape');return {response:new Response('{}'),data:{output_text:JSON.stringify({tipo:aiMode==='question'?'DUVIDA':'ERRO',risco:aiMode==='business'?'EMPRESA':'ROTINA',resumo:'Resumo teste',resposta:'Recebemos seu relato e organizamos as informações.',esperado:'Manter data',passos:'Mudar status'})}};}}
 };
 function mod(name){if(cache[name])return cache[name];const out=ts.transpileModule(fs.readFileSync(name+'.ts','utf8'),{fileName:name+'.ts',compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true},reportDiagnostics:true});assert.equal(out.diagnostics.length,0,name);const exports={};cache[name]=exports;vm.runInNewContext(out.outputText,{exports,require:n=>n in stubs?stubs[n]:n.startsWith('@/')?mod(n.slice(2)):require(n),process,Buffer,File,FormData,Response,Request,AbortSignal,URL,Date,Intl,console});return exports;}
 await pg.exec("CREATE TABLE vendedores(id uuid primary key);INSERT INTO vendedores VALUES('"+uid+"'),('"+other+"');");
 process.env.UPLOAD_DIR='/tmp/fdc-support-test-'+process.pid;process.env.OPENAI_API_KEY='synthetic-key';
 const schema=mod('lib/support-schema');await schema.ensureSupportSchema();
 const svc=mod('lib/support-service'),rules=mod('lib/support-rules'),http=mod('lib/support-http');
 let n=0;function check(value,msg){assert.ok(value,msg);n++;}
 const key='10000000-0000-0000-0000-000000000001';
 function form(k=key){const f=new FormData();f.set('texto','Ao mudar o pedido, a data mudou.');f.set('pagina','/calendario?secret=omit');f.set('solicitacao_id',k);return f;}
 const f=form();f.append('arquivos',new File([Buffer.from([137,80,78,71,13,10,26,10,0])],'teste.png',{type:'image/png'}));
 const result=await svc.criarOuResponderSuporte(session,f);check(result.novo,'create');
 const repeated=await svc.criarOuResponderSuporte(session,form());check(!repeated.novo&&repeated.id===result.id,'dedupe');
 check((await query('SELECT count(*)::int AS n FROM suporte_mensagens')).rows[0].n===1,'one message');
 check((await query('SELECT pagina FROM suporte_chamados')).rows[0].pagina==='/calendario','strip query');
 const printable=(await query('SELECT id FROM suporte_anexos')).rows[0].id;
 await svc.analisarSuporte(result.id);
 let p=(await query('SELECT * FROM suporte_chamados')).rows[0];
 check(p.status==='AGUARDANDO_CONEXAO','no fake executor');
 check(lastPayload.store===false&&lastPayload.input[0].content.some(c=>c.type==='input_image'),'image and store false');
 check(!p.prompt_tecnico.includes('synthetic-key'),'no credentials in prompt');
 await assert.rejects(()=>http.chamadoPermitido(result.id,{userId:other,usuario:'other'}),e=>e.status===404);n++;
 const getFile=mod('app/api/ajuda/[id]/anexos/[anexoId]/route');
 session={userId:other,nome:'Outro',usuario:'other'};
 check((await getFile.GET(new Request('https://local'),{params:Promise.resolve({id:result.id,anexoId:printable})})).status===404,'attachment isolation');
 session={userId:uid,nome:'Teste',usuario:'teste'};
 check((await getFile.GET(new Request('https://local'),{params:Promise.resolve({id:result.id,anexoId:printable})})).status===200,'owner attachment');
 const invalid=form('10000000-0000-0000-0000-000000000002');invalid.append('arquivos',new File(['fake'],'fake.png',{type:'image/png'}));
 await assert.rejects(()=>svc.criarOuResponderSuporte(session,invalid));n++;
 check((await query('SELECT count(*)::int AS n FROM suporte_chamados')).rows[0].n===1,'invalid print no ticket');
 await query("UPDATE suporte_chamados SET analise_em=now()-interval '2 minutes'");aiMode='fail';await svc.analisarSuporte(result.id);
 p=(await query('SELECT * FROM suporte_chamados')).rows[0];check(p.status==='RECEBIDO'&&p.analise_erro&&!p.analise_erro.includes('secret'),'provider failure preserves ticket');
 const worker=mod('app/api/ajuda/executor/route');
 check((await worker.POST(new Request('https://local',{method:'POST',body:'{}'}))).status===401,'worker denied without secret');
 process.env.FDC_SUPPORT_WORKER_TOKEN='a'.repeat(40);
 const req=body=>new Request('https://local',{method:'POST',headers:{authorization:'Bearer '+process.env.FDC_SUPPORT_WORKER_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(body)});
 await query("UPDATE suporte_chamados SET status='FILA_TECNICA'");
 const claimed=await (await worker.POST(req({acao:'retirar'}))).json();check(claimed.tarefa?.id===result.id,'claim job');
 check(!(await (await worker.POST(req({acao:'retirar'}))).json()).tarefa,'no double claim');
 check(!claimed.tarefa.anexos[0].url.includes('lease='),'lease not in URL');
 check((await worker.POST(req({acao:'atualizar',id:result.id,lease_token:claimed.tarefa.lease_token,status:'DISPONIVEL',mensagem:'Está pronto para conferir.'}))).status===409,'no fake publication without evidence');
 const feedback=mod('app/api/ajuda/[id]/route');
 const reopen=await feedback.PATCH(new Request('https://local',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'reabrir'})}),{params:Promise.resolve({id:result.id})});
 check(reopen.status===200,'reopen');
 check((await worker.POST(req({acao:'atualizar',id:result.id,lease_token:claimed.tarefa.lease_token,status:'EM_CORRECAO',mensagem:'A correção está sendo verificada.'}))).status===409,'stale worker rejected');
 p=(await query('SELECT * FROM suporte_chamados')).rows[0];check(!p.lease_token&&p.status==='RECEBIDO','reopen invalidates lease');
 check(rules.paginaSuporte('//evil')==='/'&&rules.paginaSuporte('/vendas?token=xxx')==='/vendas','page sanitizer');
 check((await feedback.PATCH(new Request('https://local',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'autorizar',motivo:'Alterar todos os pagamentos'})}),{params:Promise.resolve({id:result.id})})).status===403,'staff cannot authorize business scope');
 await query("UPDATE suporte_chamados SET analise_em=now()-interval '2 minutes'");aiMode='business';await svc.analisarSuporte(result.id);
 check((await query('SELECT status FROM suporte_chamados')).rows[0].status==='AGUARDANDO_EMPRESA','business approval required');
 const listRoute=mod('app/api/ajuda/route');
 await query("UPDATE suporte_chamados SET status='EM_ANALISE',analise_token=gen_random_uuid(),analise_em=now()-interval '3 minutes'");
 const recovered=await listRoute.GET(new Request('https://local/api/ajuda'));
 check(recovered.status===200,'stale analysis recovery request');
 check((await query('SELECT status,analise_token FROM suporte_chamados')).rows[0].status==='RECEBIDO','crashed analysis recovers without losing ticket');
 console.log('PASS: '+n+' checks for private attachments, idempotency, image triage, provider outage, worker auth/leases, publication evidence and business approval.');
 await pg.close();fs.rmSync(process.env.UPLOAD_DIR,{recursive:true,force:true});
})().catch(e=>{console.error(e);process.exit(1)});

