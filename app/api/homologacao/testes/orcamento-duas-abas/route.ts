import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const {acao}=await request.json().catch(()=>({}));if(!["preparar","verificar"].includes(acao))return Response.json({ok:false,erro:"Ação inválida"},{status:400});
 const tag="HOMOLOG_UI109:"+session.userId,cx=await db.connect();
 try{
  await cx.query("BEGIN");await cx.query("SET LOCAL lock_timeout='3s'");await cx.query("SET LOCAL statement_timeout='10s'");
  await cx.query("SELECT pg_advisory_xact_lock(hashtext($1))",[tag]);
  const off=Boolean((await cx.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
  if(!off)throw Error("Automações devem permanecer desligadas");
  let rows=(await cx.query("SELECT * FROM processos WHERE origem=$1 AND vendedor_id=$2 FOR UPDATE",[tag,session.userId])).rows;
  if(rows.length>1)throw Error("Identidade ambígua da fixture");
  if(acao==="preparar"){
   if(!rows.length){
    const c=(await cx.query("INSERT INTO clientes(nome,equipe_empresa,observacoes,ativo,recebe_campanhas) VALUES('Cliente Ficticio UI109','TESTE UI109',$1,true,false) RETURNING id",[tag])).rows[0];
    const p=(await cx.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,desconto_total,ativo) VALUES($1,$2,'TESTE UI109',$3,$3,'ORCAMENTO','EM_ABERTO',20,0,0,true) RETURNING *",[c.id,session.userId,tag])).rows[0];
    await cx.query("INSERT INTO processo_itens(processo_id,descricao,quantidade,valor_unitario,desconto,subtotal) VALUES($1,'ITEM FICTICIO UI109',1,20,0,20)",[p.id]);
    const version=(await cx.query("SELECT md5(to_jsonb(p)::text) AS versao FROM processos p WHERE id=$1",[p.id])).rows[0].versao;
    await cx.query("INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos) VALUES($1,'HOMOLOG_UI109','Fixture de duas abas',$2,$3)",[p.id,session.userId,{numero:p.numero,versao:version}]);rows=[p];
   }
   await cx.query("COMMIT");return Response.json({ok:true,preparado:true,id:rows[0].id,numero:rows[0].numero,limite:"Abra TESTE UI109 em duas abas antes de salvar. A: observação HOMOLOG_UI109_VENCEDOR, salvar. B: HOMOLOG_UI109_OBSOLETO, salvar deve rejeitar. Feche e reabra B; confirme vencedor, altere para HOMOLOG_UI109_RECUPERADO e salve. Volte para verificar e limpar. Sem mudar itens ou valores."});
  }
  if(rows.length!==1)throw Error("Prepare primeiro a fixture");const p=rows[0],testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
  const customer=(await cx.query("SELECT id FROM clientes WHERE id=$1 AND observacoes=$2 AND nome='Cliente Ficticio UI109'",[p.cliente_id,tag])).rowCount===1;
  if(!customer)throw Error("Identidade do cliente divergiu; fixture preservada");
  const h=(await cx.query("SELECT tipo_evento,dados_novos FROM processo_historico WHERE processo_id=$1",[p.id])).rows;
  const items=(await cx.query("SELECT * FROM processo_itens WHERE processo_id=$1",[p.id])).rows;
  add("Observação final recuperada pela interface",p.observacoes==="HOMOLOG_UI109_RECUPERADO");
  add("Duas gravações válidas sem histórico da rejeição",h.filter(x=>x.tipo_evento==="EDICAO").length===2);
  add("Número, fase e status preservados",p.numero===h.find(x=>x.tipo_evento==="HOMOLOG_UI109")?.dados_novos?.numero&&p.fase==="ORCAMENTO"&&p.status==="EM_ABERTO");
  add("Item e total preservados",items.length===1&&items[0].descricao==="ITEM FICTICIO UI109"&&Number(items[0].quantidade)===1&&Number(items[0].valor_unitario)===20&&Number(items[0].subtotal)===20&&Number(p.valor_total)===20);
  add("Sem pagamento, produção, estoque ou calendário",Number(p.valor_pago)===0&&p.data_inicio_producao==null&&p.estoque_baixado_em==null&&(await cx.query("SELECT id FROM pagamentos WHERE processo_id=$1",[p.id])).rowCount===0&&(await cx.query("SELECT id FROM eventos_calendario WHERE processo_id=$1",[p.id])).rowCount===0);
  add("Automações continuam desligadas",off);
  if(testes.some(x=>!x.passou)){await cx.query("ROLLBACK");return Response.json({ok:false,total:testes.length,aprovados:testes.filter(x=>x.passou).length,testes,erro:"Fixture preservada após falha"},{status:409})}
  await cx.query("DELETE FROM processo_historico WHERE processo_id=$1",[p.id]);await cx.query("DELETE FROM processo_itens WHERE processo_id=$1",[p.id]);await cx.query("DELETE FROM processos WHERE id=$1 AND origem=$2",[p.id,tag]);
  await cx.query("DELETE FROM clientes WHERE id=$1 AND observacoes=$2 AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[p.cliente_id,tag]);
  add("Fixture própria removida",(await cx.query("SELECT id FROM processos WHERE id=$1",[p.id])).rowCount===0&&(await cx.query("SELECT id FROM clientes WHERE id=$1",[p.cliente_id])).rowCount===0);
  await cx.query("COMMIT");return Response.json({ok:true,total:testes.length,aprovados:testes.length,testes,limite:"Banco confirma duas gravações e estado final; evidência visual das duas abas e rejeição deve ser registrada pelo operador. Sem pagamentos, mensagens ou produção."});
 }catch(e){await cx.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,280)},{status:500})}
 finally{cx.release()}
}
