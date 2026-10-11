import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "crypto";
import {ensureFinanceSchema} from "@/lib/ensure-finance-schema";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const tag="HOMOLOG-LINK82-"+randomUUID(),parties:{table:string;id:string;field:string}[]=[];
 const cleanup=async()=>{
  for(const kind of ["pagar","receber"]){const table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id";
   await db.query("DELETE FROM "+table+" c WHERE descricao=$1 AND observacoes=$1 AND COALESCE(valor_pago,0)=0 AND NOT EXISTS(SELECT 1 FROM "+ledger+" WHERE "+fk+"=c.id)",[tag]);
  }
  for(const p of parties)await db.query("DELETE FROM "+p.table+" WHERE id=$1 AND "+p.field+"=$2",[p.id,tag]);
 };
 try{
  await ensureFinanceSchema();const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  add("Automações desligadas antes da disputa",await off());
  for(const kind of ["pagar","receber"] as const){
   const table=kind==="pagar"?"contas_pagar":"contas_receber",partyTable=kind==="pagar"?"fornecedores":"clientes",field=kind==="pagar"?"nome_razao_social":"nome",partyField=kind==="pagar"?"fornecedor_id":"cliente_id",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id";
   const party=(await db.query("INSERT INTO "+partyTable+"("+field+",ativo) VALUES($1,true) RETURNING id",[tag])).rows[0].id;parties.push({table:partyTable,id:party,field});
   const createSql=kind==="pagar"?"INSERT INTO contas_pagar(descricao,observacoes,valor,valor_pago,status) VALUES($1,$1,1,0,'PENDENTE') RETURNING id":"INSERT INTO contas_receber(descricao,observacoes,cliente_nome_manual,valor,valor_pago,status,origem) VALUES($1,$1,'TESTE LINK82',1,0,'PENDENTE','MANUAL') RETURNING id";
   const id=(await db.query(createSql,[tag])).rows[0].id;
   const base={descricao:tag,observacoes:tag,valor:1.20,vencimento:"2028-02-29",cliente_nome_manual:"TESTE LINK82",[partyField]:party};
   const call=async(method:"POST"|"PUT")=>{const r=await fetch("http://127.0.0.1:"+port+"/api/financeiro/"+kind+(method==="PUT"?"/"+id:""),{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:JSON.stringify(base),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});return {status:r.status,body:await r.json().catch(()=>({}))}};
   const count=async()=>Number((await db.query("SELECT count(*)::int AS n FROM "+table+" WHERE descricao=$1 AND observacoes=$1",[tag])).rows[0].n);
   const snapshot=async()=>(await db.query("SELECT valor,valor_pago,status,to_char(vencimento,'YYYY-MM-DD') AS data,"+partyField+" AS party FROM "+table+" WHERE id=$1",[id])).rows[0];
   const initial=await snapshot();add(kind+" conta e cadastro fictícios próprios criados",await count()===1&&initial.party===null&&Number(initial.valor)===1);
   const holder=await db.connect();
   try{
    await holder.query("BEGIN");await holder.query("SET LOCAL idle_in_transaction_session_timeout='20s'");
    const own=await holder.query("SELECT id FROM "+partyTable+" WHERE id=$1 AND "+field+"=$2 FOR UPDATE",[party,tag]);add(kind+" bloqueio retido somente no cadastro próprio",own.rowCount===1);
    const [post,put]=await Promise.all([call("POST"),call("PUT")]);
    add(kind+" POST aguarda referência e retorna 503",post.status===503&&post.body.ok===false);
    add(kind+" PUT aguarda referência e retorna 503",put.status===503&&put.body.ok===false);
    add(kind+" POST orienta aguardar sem erro SQL",post.body.erro==="Cadastro em atualização. Aguarde e tente novamente.");
    add(kind+" PUT orienta aguardar sem erro SQL",put.body.erro==="Conta em atualização. Aguarde e tente novamente.");
    add(kind+" POST bloqueado não cria conta",await count()===1);
    add(kind+" PUT bloqueado preserva conta",JSON.stringify(await snapshot())===JSON.stringify(initial));
   }finally{try{await holder.query("ROLLBACK")}finally{holder.release()}}
   const post=await call("POST");add(kind+" POST recupera após rollback do bloqueio",post.status===201&&typeof post.body.id==="string"&&await count()===2);
   const put=await call("PUT");add(kind+" PUT recupera após rollback do bloqueio",put.status===200&&put.body.ok===true);
   const linked=await snapshot();add(kind+" edição recuperada mantém vínculo e data",linked.party===party&&linked.data==="2028-02-29"&&Number(linked.valor)===1.20&&Number(linked.valor_pago)===0);
   // Only disposable fixtures created by this request can be detached/deleted.
   await db.query("UPDATE "+table+" SET "+partyField+"=NULL"+(kind==="receber"?",cliente_nome_manual='TESTE LINK82'":"")+" WHERE descricao=$1 AND observacoes=$1 AND "+partyField+"=$2 AND COALESCE(valor_pago,0)=0",[tag,party]);
   const gone=await db.query("DELETE FROM "+partyTable+" p WHERE id=$1 AND "+field+"=$2 AND NOT EXISTS(SELECT 1 FROM "+table+" WHERE "+partyField+"=p.id)",[party,tag]);add(kind+" referência removida é somente a fixture própria",gone.rowCount===1);
   const unlinked=await snapshot(),missingPost=await call("POST"),missingPut=await call("PUT");
   add(kind+" POST rejeita referência removida sem gravar",missingPost.status===400&&missingPost.body.erro==="Cliente ou fornecedor não encontrado."&&await count()===2);
   add(kind+" PUT rejeita referência removida preservando conta",missingPut.status===400&&missingPut.body.erro==="Cliente ou fornecedor não encontrado."&&JSON.stringify(await snapshot())===JSON.stringify(unlinked));
   add(kind+" nenhuma operação cria lançamentos",(await db.query("SELECT id FROM "+ledger+" WHERE "+fk+" IN(SELECT id FROM "+table+" WHERE descricao=$1 AND observacoes=$1)",[tag])).rowCount===0);
  }
  await cleanup();for(const table of ["contas_pagar","contas_receber"])add(table+" fixtures removidas",(await db.query("SELECT id FROM "+table+" WHERE descricao=$1 OR observacoes=$1",[tag])).rowCount===0);
  for(const p of parties)add(p.table+" fixture ausente após limpeza",(await db.query("SELECT id FROM "+p.table+" WHERE id=$1",[p.id])).rowCount===0);
  add("Automações permanecem desligadas após disputa",await off());
  return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Bloqueio PostgreSQL real de fornecedor/cliente fictício próprio. POST e PUT HTTP aguardam, falham de modo recuperável e funcionam após rollback. Referência removida é rejeitada sem novas gravações. Não testa todas as ordens concorrentes de exclusão pela interface; não registra pagamentos ou envia mensagens."});
 }catch(e){return Response.json({ok:false,erro:String(e).slice(0,220),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500})}
 finally{await cleanup()}
}
