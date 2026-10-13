import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "node:crypto";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const tag="HOMOLOG_API102:"+randomUUID(),ids:string[]=[],testes:{nome:string;passou:boolean}[]=[],evidencias:unknown[]=[];
 let customer:string|undefined,thread:string|undefined,erro:string|undefined;
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 const cleanup=async()=>{
  const cx=await db.connect();try{
   await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='5s'");
   const own=await cx.query("SELECT id,valor_pago,data_inicio_producao,estoque_baixado_em FROM processos WHERE id=ANY($1::uuid[]) AND origem=$2 AND observacoes=$2 FOR UPDATE",[ids,tag]);
   if(own.rows.length!==ids.length||own.rows.some(p=>Number(p.valor_pago)!==0||p.data_inicio_producao!=null||p.estoque_baixado_em!=null))throw Error("Fixtures alteradas inesperadamente; preservadas");
   if((await cx.query("SELECT id FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids])).rowCount||(await cx.query("SELECT id FROM eventos_calendario WHERE processo_id=ANY($1::uuid[])",[ids])).rowCount)throw Error("Efeitos inesperados; fixtures preservadas");
   if(thread){if((await cx.query("SELECT id FROM whatsapp_thread_mensagens WHERE thread_id=$1",[thread])).rowCount)throw Error("Mensagens inesperadas; fixture preservada");await cx.query("DELETE FROM whatsapp_threads WHERE id=$1 AND wa_id=$2 AND ativo=false AND modo_atendimento='HUMANO'",[thread,tag]);}
   await cx.query("DELETE FROM processo_historico WHERE processo_id=ANY($1::uuid[])",[ids]);await cx.query("DELETE FROM processo_itens WHERE processo_id=ANY($1::uuid[])",[ids]);await cx.query("DELETE FROM processos WHERE id=ANY($1::uuid[]) AND origem=$2 AND observacoes=$2",[ids,tag]);
   if(customer)await cx.query("DELETE FROM clientes c WHERE id=$1 AND observacoes=$2 AND nome='Cliente Ficticio API102' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=c.id)",[customer,tag]);
   await cx.query("COMMIT");
  }catch(e){await cx.query("ROLLBACK");throw e}finally{cx.release()}
 };
 try{
  if(!await off())return Response.json({ok:false,erro:"Automações ligadas"},{status:409});add("Automações desligadas no início",true);
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível");const port=Number(process.env.PORT||8080);
  const call=async(method:string,id:string,body?:unknown)=>{const r=await fetch("http://127.0.0.1:"+port+"/api/orcamentos/"+id,{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:body===undefined?undefined:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});return {status:r.status,data:await r.json().catch(()=>({}))}};
  customer=(await db.query("INSERT INTO clientes(nome,observacoes,ativo,recebe_campanhas) VALUES('Cliente Ficticio API102',$1,false,false) RETURNING id",[tag])).rows[0].id;
  for(const [fase,status] of [["ORCAMENTO","EM_ABERTO"],["VENDA","LAYOUT_APROVACAO"],["VENDA","ENTREGUE"]]){
   const id=(await db.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,ativo) VALUES($1,$2,'TESTE API102',$3,$3,$4,$5,1,0,true) RETURNING id",[customer,session.userId,tag,fase,status])).rows[0].id;ids.push(id);
   await db.query("INSERT INTO processo_itens(processo_id,descricao,quantidade,valor_unitario,desconto,subtotal) VALUES($1,$2,1,1,0,1)",[id,tag]);
  }
  const [quote,sale,delivered]=ids;
  thread=(await db.query("INSERT INTO whatsapp_threads(wa_id,nome,cliente_id,processo_id,modo_atendimento,ativo) VALUES($1,'Teste API102',$2,$3,'HUMANO',false) RETURNING id",[tag,customer,sale])).rows[0].id;
  const snapshot=async(id:string)=>JSON.stringify((await db.query("SELECT to_jsonb(p) AS dados,(SELECT count(*)::int FROM processo_itens WHERE processo_id=p.id) AS itens,(SELECT count(*)::int FROM processo_historico WHERE processo_id=p.id) AS historico FROM processos p WHERE p.id=$1",[id])).rows[0]);
  const originals=await Promise.all(ids.map(snapshot));
  const versionOf=async(id:string)=>{const r=await call("GET",id);const v=r.data.orcamento?.versao;if(r.status!==200||typeof v!=="string"||!/^[a-f0-9]{32}$/.test(v))throw Error("Versão atual da fixture indisponível");return v;};
  const body={cliente_id:customer,vendedor_id:session.userId,origem:tag,observacoes:tag,equipe_empresa:"TESTE API102",fase:"ORCAMENTO",status:"EM_ABERTO",itens:[{descricao:tag,quantidade:2,valor_unitario:1}]};
  const conversion=await call("PUT",quote,{...body,fase:"VENDA"});evidencias.push({conversaoPorEdicao:conversion});add("PUT não converte orçamento em venda",conversion.status===409&&conversion.data.erro==="Use Aprovar para converter o orçamento em venda.");add("Conversão rejeitada preserva orçamento, itens e histórico",await snapshot(quote)===originals[0]);
  for(const status of ["PRENSA","ENTREGUE","CANCELADA"]){const r=await call("PUT",quote,{...body,status,versao:await versionOf(quote)});add("PUT rejeita status "+status+" no orçamento",r.status===400&&r.data.erro==="Status de orçamento inválido.");}
  add("Status rejeitados preservam todos os dados",await snapshot(quote)===originals[0]);
  for(const [id,label] of [[sale,"venda convertida"],[delivered,"venda entregue"]]){
   const put=await call("PUT",id,{...body,versao:await versionOf(id)}),del=await call("DELETE",id);evidencias.push({label,put,del});
   add("PUT não altera "+label+" pelo editor de orçamento",put.status===409);add("DELETE não inativa "+label+" pela rota de orçamento",del.status===409);
  }
  add("Vendas, itens, valores e histórico preservados",await snapshot(sale)===originals[1]&&await snapshot(delivered)===originals[2]);
  add("Exclusão rejeitada não desfaz vínculo da conversa fictícia",(await db.query("SELECT processo_id FROM whatsapp_threads WHERE id=$1 AND wa_id=$2",[thread,tag])).rows[0]?.processo_id===sale);
  add("PATCH de orçamento não altera venda",(await call("PATCH",sale,{status:"EM_NEGOCIACAO",versao:await versionOf(sale)})).status===404&&await snapshot(sale)===originals[1]);
  for(const method of ["GET","PUT","PATCH","DELETE"])add(method+" rejeita ID malformado sem dados alterados",(await call(method,"malformado",method==="PUT"?body:method==="PATCH"?{status:"EM_ABERTO"}:undefined)).status===400);
  for(const method of ["PUT","PATCH"])for(const invalid of [null,[]])add(method+" rejeita corpo "+(invalid===null?"nulo":"array"),(await call(method,quote,invalid)).status===400);
  const edited=await call("PUT",quote,{...body,status:"EM_NEGOCIACAO",versao:await versionOf(quote)});const current=(await db.query("SELECT fase,status,valor_total FROM processos WHERE id=$1",[quote])).rows[0];
  add("PUT válido continua editando orçamento",edited.status===200&&current.fase==="ORCAMENTO"&&current.status==="EM_NEGOCIACAO"&&Number(current.valor_total)===2);
  add("DELETE válido continua inativando orçamento",(await call("DELETE",quote)).status===200&&(await db.query("SELECT ativo FROM processos WHERE id=$1",[quote])).rows[0]?.ativo===false);
  add("Nenhuma mensagem criada na conversa fictícia",(await db.query("SELECT id FROM whatsapp_thread_mensagens WHERE thread_id=$1",[thread])).rowCount===0);
  add("Nenhum pagamento ou efeito de produção",(await db.query("SELECT id FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids])).rowCount===0&&(await db.query("SELECT id FROM processos WHERE id=ANY($1::uuid[]) AND (valor_pago<>0 OR data_inicio_producao IS NOT NULL OR estoque_baixado_em IS NOT NULL)",[ids])).rowCount===0);
 }catch(e){erro=String(e).slice(0,280)}
 finally{try{await cleanup()}catch(e){erro=(erro?erro+"; ":"")+"Limpeza: "+String(e).slice(0,280)}}
 add("Processos próprios removidos",(await db.query("SELECT id FROM processos WHERE origem=$1 OR observacoes=$1",[tag])).rowCount===0);add("Cliente e conversa próprios removidos",(await db.query("SELECT id FROM clientes WHERE observacoes=$1",[tag])).rowCount===0&&(await db.query("SELECT id FROM whatsapp_threads WHERE wa_id=$1",[tag])).rowCount===0);add("Automações continuam desligadas",await off());
 return Response.json({ok:!erro&&testes.every(t=>t.passou),erro,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,evidencias,limite:"PUT/DELETE/PATCH reais em orçamento e duas vendas fictícias, uma marcada como entregue por SQL e sem pagamentos. Confere rejeições sem perda de itens/histórico/vínculo, edição e exclusão lógica válidas e limpeza. Não testa o ciclo comercial de entrega, permissões por cargo ou toda concorrência de edição. Sem mensagens ou pagamentos."},{status:erro?500:200,headers:{"Cache-Control":"no-store"}});
}
