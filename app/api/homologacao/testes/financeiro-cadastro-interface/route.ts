import {getSession} from "@/lib/auth";
import {cookies} from "next/headers";
import {db} from "@/lib/db";
import {ensureFinanceSchema} from "@/lib/ensure-finance-schema";
import {ensureManualAccountIdempotencySchema} from "@/lib/manual-account-idempotency";
import {ensureCadastroUI84,cadastroUI84Tag} from "@/lib/homologacao-contas-cadastro-ui";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 const action=(await request.json().catch(()=>null))?.acao;if(!["preparar","verificar","limpar"].includes(action))return Response.json({ok:false,erro:"Ação inválida."},{status:400});
 await ensureFinanceSchema();await ensureManualAccountIdempotencySchema();await ensureCadastroUI84();const c=await db.connect();
 try{
  await c.query("BEGIN");await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",["UI84:"+session.userId]);
  if(action==="limpar"){
   for(const kind of ["pagar","receber"]){const table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id",tag=cadastroUI84Tag(session.userId,kind);
    const rows=(await c.query("SELECT id,valor_pago FROM "+table+" WHERE descricao=$1 AND observacoes=$1 FOR UPDATE",[tag])).rows;
    for(const row of rows)if(Number(row.valor_pago)!==0||(await c.query("SELECT id FROM "+ledger+" WHERE "+fk+"=$1",[row.id])).rowCount){await c.query("ROLLBACK");return Response.json({ok:false,erro:"Fixture possui lançamento; limpeza bloqueada."},{status:409})}
    await c.query("DELETE FROM contas_manuais_solicitacoes s WHERE usuario_id=$1 AND tipo=$2 AND conta_id IN(SELECT id FROM "+table+" WHERE descricao=$3 AND observacoes=$3)",[session.userId,kind,tag]);
    await c.query("DELETE FROM "+table+" WHERE descricao=$1 AND observacoes=$1 AND COALESCE(valor_pago,0)=0",[tag]);await c.query("DELETE FROM homolog_contas_cadastro_ui84 WHERE usuario_id=$1 AND tipo=$2",[session.userId,kind]);
   }
   await c.query("COMMIT");return Response.json({ok:true,limite:"Limpeza de fixtures UI84 próprias sem pagamentos. Não aprova a bateria."});
  }
  if(action==="preparar"){
   if((await c.query("SELECT usuario_id FROM homolog_contas_cadastro_ui84 WHERE usuario_id=$1",[session.userId])).rowCount){await c.query("ROLLBACK");return Response.json({ok:false,erro:"Fixture já preparada. Conclua os cadastros e verifique antes de repetir."},{status:409})}
   for(const kind of ["pagar","receber"])await c.query("INSERT INTO homolog_contas_cadastro_ui84(usuario_id,tipo) VALUES($1,$2)",[session.userId,kind]);
   await c.query("COMMIT");return Response.json({ok:true,instrucoes:"Em Pagar e Receber abra Nova Conta. Descrição e observações devem ser o marcador do tipo abaixo; valor 1,00 e vencimento 2028-02-29. Receber usa cliente manual TESTE UI84. Salve, confira bloqueios durante o atraso, observe resposta incerta, feche/reabra Nova Conta e repita sem alterar os dados. Volte para verificar e limpar.",pagar:cadastroUI84Tag(session.userId,"pagar"),receber:cadastroUI84Tag(session.userId,"receber")});
  }
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});add("Automações desligadas antes da conferência",await off());
  for(const kind of ["pagar","receber"] as const){
   const table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id",tag=cadastroUI84Tag(session.userId,kind);
   const fixture=(await c.query("SELECT * FROM homolog_contas_cadastro_ui84 WHERE usuario_id=$1 AND tipo=$2 FOR UPDATE",[session.userId,kind])).rows[0];
   const rows=(await c.query("SELECT *,to_char(vencimento,'YYYY-MM-DD') AS data FROM "+table+" WHERE descricao=$1 AND observacoes=$1 FOR UPDATE",[tag])).rows;
   const row=rows[0];add(kind+" fixture pertence ao operador",fixture?.usuario_id===session.userId);add(kind+" apenas uma conta foi criada",rows.length===1);
   add(kind+" valor preservado em 1,00",Number(row?.valor)===1);add(kind+" data preservada",row?.data==="2028-02-29");
   add(kind+" sem confirmação financeira",Number(row?.valor_pago)===0&&row?.status==="PENDENTE");
   add(kind+" cadastro fictício sem vínculo real",kind==="pagar"?row?.fornecedor_id===null:row?.cliente_id===null&&row?.cliente_nome_manual==="TESTE UI84");
   const http=await fetch("http://127.0.0.1:"+port+"/api/financeiro/"+kind,{headers:{Cookie:"fdc_session="+auth},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)}),listed=await http.json().catch(()=>({}));
   add(kind+" leitura HTTP retorna data civil correta",http.status===200&&listed.contas?.find((x:{id:string})=>x.id===row?.id)?.vencimento==="2028-02-29");
   const keys=(await c.query("SELECT * FROM contas_manuais_solicitacoes WHERE usuario_id=$1 AND tipo=$2 AND conta_id=$3",[session.userId,kind,row?.id??null])).rows;
   add(kind+" uma chave de criação registrada",keys.length===1&&keys[0]?.resposta?.id===row?.id&&keys[0]?.resposta?.ok===true);
   add(kind+" falha pós-commit corresponde à chave da conta",!!fixture?.falha_chave&&fixture.falha_chave===keys[0]?.solicitacao_id);
   add(kind+" retentativa usou a mesma chave",!!fixture?.retentativa_chave&&fixture.retentativa_chave===fixture.falha_chave);
   add(kind+" nenhum lançamento foi criado",!!row&&(await c.query("SELECT id FROM "+ledger+" WHERE "+fk+"=$1",[row.id])).rowCount===0);
  }
  if(!testes.every(t=>t.passou)){await c.query("ROLLBACK");return Response.json({ok:false,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Fixture preservada para concluir ou investigar; nenhuma limpeza de dados incompletos."})}
  for(const kind of ["pagar","receber"]){const table=kind==="pagar"?"contas_pagar":"contas_receber",tag=cadastroUI84Tag(session.userId,kind);
   await c.query("DELETE FROM contas_manuais_solicitacoes s WHERE usuario_id=$1 AND tipo=$2 AND conta_id IN(SELECT id FROM "+table+" WHERE descricao=$3 AND observacoes=$3)",[session.userId,kind,tag]);
   const deleted=await c.query("DELETE FROM "+table+" WHERE descricao=$1 AND observacoes=$1 AND COALESCE(valor_pago,0)=0",[tag]);await c.query("DELETE FROM homolog_contas_cadastro_ui84 WHERE usuario_id=$1 AND tipo=$2",[session.userId,kind]);
   add(kind+" limpeza exclusiva de conta, chave e fixture",deleted.rowCount===1&&(await c.query("SELECT id FROM "+table+" WHERE descricao=$1 AND observacoes=$1",[tag])).rowCount===0);
  }
  add("Automações permanecem desligadas",await off());await c.query("COMMIT");return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Conferência no banco da criação e repetição pelos formulários com 503 pós-commit controlado e chave original. Sem pagamentos ou mensagens. Reabrir modal na mesma página; recarga/navegação e outras abas ainda precisam de etapa própria."});
 }catch(e){await c.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,220)},{status:500})}
 finally{c.release()}
}
