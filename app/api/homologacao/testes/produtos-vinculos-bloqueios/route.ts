import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "node:crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 const tag="TESTE HOMOLOG_API141:"+randomUUID(),testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[];
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 let product:string|undefined,processId:string|undefined,item:string|undefined,holder:any,discard=false,erro:string|undefined,before:string|undefined;
 const snapshot=async()=>JSON.stringify((await db.query("SELECT (SELECT md5(COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id)::text,'[]')) FROM produtos p WHERE nome<>$1) AS produtos,(SELECT md5(COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id)::text,'[]')) FROM processos p WHERE observacoes IS DISTINCT FROM $1) AS processos",[tag])).rows[0]);
 const cleanup=async(scope:{product?:string;processId?:string;tag:string}={product,processId,tag})=>{
  const {product,processId,tag}=scope;
  const cx=await db.connect();let destroy=false;
  try{
   await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='3s'");await cx.query("SET LOCAL statement_timeout='10s'");
   const p=await cx.query("SELECT id,valor_pago,data_inicio_producao,estoque_baixado_em FROM processos WHERE id=$1 AND observacoes=$2 AND vendedor_id=$3 AND fase='ORCAMENTO' AND status='EM_ABERTO' AND ativo=false AND cliente_id IS NULL AND equipe_empresa=$2 AND valor_total=0 FOR UPDATE",[processId??null,tag,session.userId]);
   if(p.rows.some((r:any)=>Number(r.valor_pago)!==0||r.data_inicio_producao!=null||r.estoque_baixado_em!=null))throw Error("Efeito comercial inesperado; preservado.");
   if(processId&&p.rowCount!==1)throw Error("Identidade do processo divergente.");
   if(processId){
    const counts=await cx.query("SELECT (SELECT count(*) FROM pagamentos WHERE processo_id=$1)+(SELECT count(*) FROM processo_historico WHERE processo_id=$1)+(SELECT count(*) FROM fiscal_documentos WHERE processo_id=$1)+(SELECT count(*) FROM eventos_calendario WHERE processo_id=$1)+(SELECT count(*) FROM contas_receber WHERE processo_id=$1)+(SELECT count(*) FROM whatsapp_threads WHERE processo_id=$1) AS n",[processId]);
    if(Number(counts.rows[0]?.n)!==0)throw Error("Vínculos inesperados; preservados.");
    const wrong=await cx.query("SELECT id FROM processo_itens WHERE processo_id=$1 AND (produto_id IS DISTINCT FROM $2::uuid OR descricao IS DISTINCT FROM $3 OR quantidade<>1 OR subtotal<>0)",[processId,product,tag]);
    if(wrong.rowCount)throw Error("Itens não comprovados; preservados.");
    await cx.query("DELETE FROM processo_itens WHERE processo_id=$1 AND produto_id=$2 AND descricao=$3",[processId,product,tag]);
    await cx.query("DELETE FROM processos WHERE id=$1 AND observacoes=$2 AND vendedor_id=$3 AND fase='ORCAMENTO'",[processId,tag,session.userId]);
   }
   if(product){
    const own=await cx.query("SELECT id FROM produtos WHERE id=$1 AND nome=$2 AND preco=0 AND ativo=false FOR UPDATE",[product,tag]);
    const references=await cx.query("SELECT (SELECT count(*) FROM processo_itens WHERE produto_id=$1)+(SELECT count(*) FROM estoque WHERE produto_id=$1)+(SELECT count(*) FROM movimentacoes_estoque WHERE produto_id=$1)+(SELECT count(*) FROM produto_automacoes WHERE produto_id=$1) AS n",[product]);
    if(Number(references.rows[0]?.n)!==0)throw Error("Vínculos de produto inesperados; preservado.");
    if(own.rowCount)await cx.query("DELETE FROM produtos WHERE id=$1 AND nome=$2 AND preco=0 AND ativo=false",[product,tag]);
    else if((await cx.query("SELECT id FROM produtos WHERE id=$1",[product])).rowCount)throw Error("Produto alterado externamente; preservado.");
   }
   await cx.query("COMMIT");
   return !(await db.query("SELECT id FROM produtos WHERE nome=$1 UNION ALL SELECT id FROM processos WHERE observacoes=$1",[tag])).rowCount;
  }catch(e){try{await cx.query("ROLLBACK")}catch{destroy=true}throw e}finally{cx.release(destroy)}
 };
 try{
  add("Automações desligadas no início",true);
  // Uma execução anterior comprovada deixou só o processo inativo; escopo UUID exato e mesma conta.
  const previousTag="TESTE HOMOLOG_API141:f7a08819-cd74-4291-8ccc-cb25c8bf8ba0",previousProduct="358d32c0-4c81-4cc1-90bf-c2ae3e39614c";
  const previous=await db.query("SELECT id,vendedor_id,cliente_id,fase,status,ativo,equipe_empresa,valor_total,valor_pago FROM processos WHERE observacoes=$1",[previousTag]);
  if(previous.rows.length>1||previous.rows.some((p:any)=>p.vendedor_id!==session.userId||p.cliente_id!==null||p.fase!=="ORCAMENTO"||p.status!=="EM_ABERTO"||p.ativo!==false||p.equipe_empresa!==previousTag||Number(p.valor_total)!==0||Number(p.valor_pago)!==0))throw Error("Fixture anterior divergiu; preservada.");
  const previousId=previous.rows[0]?.id;
  const recovered=await cleanup({product:previousProduct,processId:previousId,tag:previousTag});
  add("Fixture da primeira execução141 recuperada com identidade exata",recovered);
  evidencias.push({caso:"recuperação pontual anterior",tag:previousTag,processosEncontrados:previous.rows.length,limpo:recovered});
  before=await snapshot();
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  const call=async(method:string,path="",body?:unknown)=>{
   const started=Date.now(),r=await fetch("http://127.0.0.1:"+port+"/api/produtos"+path,{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:body===undefined?undefined:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)}),data=await r.json().catch(()=>({}));
   const result={status:r.status,data,ms:Date.now()-started};evidencias.push({method,path,...result});return result;
  };
  const created=await call("POST","",{nome:tag,preco:0,ativo:false});product=created.data.id;
  add("Produto fictício próprio criado201",created.status===201&&typeof product==="string");if(!product)throw Error("Produto ausente.");
  processId=(await db.query("INSERT INTO processos(fase,status,vendedor_id,equipe_empresa,observacoes,valor_total,valor_pago,ativo) VALUES('ORCAMENTO','EM_ABERTO',$1,$2,$2,0,0,false) RETURNING id",[session.userId,tag])).rows[0].id;
  const insert=async(cx:any)=>(await cx.query("INSERT INTO processo_itens(processo_id,produto_id,descricao,quantidade,valor_unitario,subtotal) VALUES($1,$2,$3,1,0,0) RETURNING id",[processId,product,tag])).rows[0].id;
  item=await insert(db);
  add("Item próprio vinculado sem valor financeiro",Boolean(item));
  const protectedResult=await call("DELETE","/"+product);
  add("Produto vinculado retorna409",protectedResult.status===409);
  add("Produto e vínculo preservados",Boolean((await db.query("SELECT pi.id FROM processo_itens pi JOIN produtos p ON p.id=pi.produto_id WHERE pi.id=$1 AND p.id=$2 AND pi.processo_id=$3 AND pi.descricao=$4",[item,product,processId,tag])).rowCount));
  holder=await db.connect();
  const held=async(child:boolean)=>{
   await holder.query("BEGIN");await holder.query("SET LOCAL idle_in_transaction_session_timeout='15s'");
   if(child)await insert(holder);else await holder.query("SELECT id FROM produtos WHERE id=$1 FOR UPDATE",[product]);
   const pid=(await holder.query("SELECT pg_backend_pid() AS pid")).rows[0].pid,request=call("DELETE","/"+product);
   let observed=false;
   for(let n=0;n<20&&!observed;n++){
    observed=Boolean((await db.query("SELECT EXISTS(SELECT 1 FROM pg_locks w JOIN pg_locks h ON w.locktype='transactionid' AND h.locktype='transactionid' AND w.transactionid=h.transactionid WHERE h.pid=$1 AND h.granted=true AND w.granted=false) AS esperando",[pid])).rows[0]?.esperando);
    if(!observed)await new Promise(resolve=>setTimeout(resolve,50));
   }
   const r=await request;
   evidencias.push({caso:child?"FK não confirmada":"linha bloqueada",esperaPgObservada:observed,ms:r.ms});
   add("Espera real PostgreSQL observada "+(child?"FK":"linha"),observed);
   add("Bloqueio responde503 limitado "+(child?"FK":"linha"),r.status===503&&r.ms>=2500&&r.ms<10000);
   add("Resposta não expõeSQL "+(child?"FK":"linha"),!JSON.stringify(r.data).match(/SELECT|UPDATE|DELETE|pg_|55P03|timeout/i));
   await holder.query("ROLLBACK");
  };
  await held(false);
  add("Após liberar linha, vínculo ainda rejeita409",(await call("DELETE","/"+product)).status===409);
  await db.query("DELETE FROM processo_itens WHERE id=$1 AND processo_id=$2 AND produto_id=$3 AND descricao=$4",[item,processId,product,tag]);
  add("Item próprio removido",!(await db.query("SELECT id FROM processo_itens WHERE id=$1",[item])).rowCount);
  await held(true);
  add("Rollback de vínculo remove item não confirmado",!(await db.query("SELECT id FROM processo_itens WHERE processo_id=$1",[processId])).rowCount);
  add("Produto preservado após duas rejeições503",(await db.query("SELECT id FROM produtos WHERE id=$1 AND nome=$2 AND preco=0 AND ativo=false",[product,tag])).rowCount===1);
  add("Após liberarFK exclusão retorna200",(await call("DELETE","/"+product)).status===200);
  add("Produto removido e nenhum item órfão",!(await db.query("SELECT id FROM produtos WHERE id=$1 UNION ALL SELECT id FROM processo_itens WHERE produto_id=$1",[product])).rowCount);
 }catch(e){erro=String(e).slice(0,300)}
 finally{
  if(holder){try{await holder.query("ROLLBACK")}catch{discard=true}holder.release(discard)}
  try{add("Limpeza exclusiva de processo/itens/produto",await cleanup())}catch(e){add("Limpeza exclusiva de processo/itens/produto",false);erro=(erro?erro+"; ":"")+"Limpeza: "+String(e).slice(0,240)}
  if(before!==undefined)add("Produtos/processos compartilhados intactos",await snapshot()===before);
 }
 add("Automações permanecem desligadas",await off());
 const payload={ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,tag,limite:"DELETE HTTP autenticado com produto/processo/item fictícios próprios. Vínculo confirmado409; bloqueio de linha eFK não confirmada observados empg_locks,503 limitado,rollback/recuperação e limpeza. Sem estoque,produção,pagamentos ou mensagens; não certifica corridas entre todos os endpoints consumidores nem perdas de edição."};
 console.info("HOMOLOG_RESULT141 "+JSON.stringify({etapa:141,executado_em:new Date().toISOString(),resultado:payload}));
 return Response.json(payload,{status:erro?500:payload.ok?200:409,headers:{"Cache-Control":"no-store"}});
}
