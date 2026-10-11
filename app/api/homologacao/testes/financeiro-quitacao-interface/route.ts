import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {ensureFinanceSchema} from "@/lib/ensure-finance-schema";
import {ensureManualPaymentIdempotencySchema} from "@/lib/manual-payment-idempotency";
import {financeiroUI78Isolado,ensureFinanceiroUI78} from "@/lib/homologacao-financeiro-quitacao-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI78Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 await ensureFinanceSchema();await ensureManualPaymentIdempotencySchema();await ensureFinanceiroUI78();
 const acao=(await request.json().catch(()=>({}))).acao;
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const c=await db.connect();
 try{
  await c.query("BEGIN");await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",["HOMOLOG_UI78:"+session.userId]);
  if(acao==="preparar"){
   if((await c.query("SELECT conta_id FROM homolog_financeiro_ui78 WHERE usuario_id=$1",[session.userId])).rowCount){await c.query("ROLLBACK");return Response.json({ok:false,erro:"Fixture já preparada. Conclua a execução existente."},{status:409});}
   for(const kind of ["pagar","receber"]){const table=kind==="pagar"?"contas_pagar":"contas_receber",tag="HOMOLOG_UI78:"+session.userId+":"+kind;
    const q=kind==="pagar"?"INSERT INTO contas_pagar(descricao,observacoes,valor,valor_pago,status) VALUES($1,$1,1,0,'PENDENTE') RETURNING id":"INSERT INTO contas_receber(descricao,observacoes,cliente_nome_manual,valor,valor_pago,status,origem) VALUES($1,$1,'TESTE UI78 RECEBER',1,0,'PENDENTE','MANUAL') RETURNING id";
    const id=(await c.query(q,[tag])).rows[0].id;await c.query("INSERT INTO homolog_financeiro_ui78(usuario_id,tipo,conta_id) VALUES($1,$2,$3)",[session.userId,kind,id]);
   }
   await c.query("COMMIT");return Response.json({ok:true,limite:"Fixtures UI78 próprias preparadas. Registre 0,30 com observação HOMOLOG_UI78_pagar_ENTRADA ou HOMOLOG_UI78_receber_ENTRADA; a entrada confirma normalmente. Em novo modal registre 0,70 com HOMOLOG_UI78_pagar_QUITACAO ou HOMOLOG_UI78_receber_QUITACAO. A quitação retorna 503 após commit. Recarregue, confira saldo zero, use Retomar confirmação e repita sem alterar dados. Volte para verificar e limpar."});
  }
  if(acao!=="verificar")throw Error("Ação inválida.");
  add("Três automações desligadas",await off());
  const owned=(await c.query("SELECT * FROM homolog_financeiro_ui78 WHERE usuario_id=$1 ORDER BY tipo FOR UPDATE",[session.userId])).rows;
  if(owned.length!==2)throw Error("Prepare as duas contas fictícias primeiro.");
  for(const f of owned){const kind=f.tipo,table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id",tag="HOMOLOG_UI78:"+session.userId+":"+kind;
   const row=(await c.query("SELECT * FROM "+table+" WHERE id=$1 FOR UPDATE",[f.conta_id])).rows[0];
   const ps=(await c.query("SELECT * FROM "+ledger+" WHERE "+fk+"=$1 ORDER BY criado_em,id",[f.conta_id])).rows;
   const first=ps.find((p:any)=>p.observacao==="HOMOLOG_UI78_"+kind+"_ENTRADA"),second=ps.find((p:any)=>p.observacao==="HOMOLOG_UI78_"+kind+"_QUITACAO");
   add(kind+" conta exclusivamente fictícia preservada",row?.descricao===tag&&row?.observacoes===tag&&Number(row?.valor)===1);
   add(kind+" exatamente dois lançamentos após retentativa",ps.length===2);
   add(kind+" entrada de 0,30 pertence ao operador",Number(first?.valor)===0.30&&first?.registrado_por===session.userId);
   add(kind+" quitação de 0,70 pertence ao operador",Number(second?.valor)===0.70&&second?.registrado_por===session.userId);
   add(kind+" interface enviou chave UUID na entrada",typeof first?.solicitacao_id==="string"&&/^[0-9a-f-]{36}$/i.test(first.solicitacao_id));
   add(kind+" novo modal gerou chave distinta",Boolean(first?.solicitacao_id&&second?.solicitacao_id&&first.solicitacao_id!==second.solicitacao_id));
   add(kind+" falha de resposta ocorreu após quitação integral",Boolean(second?.solicitacao_id&&f.falha_chave===second.solicitacao_id));
   add(kind+" retentativa recuperou chave da quitação",Boolean(second?.solicitacao_id&&f.retentativa_chave===second.solicitacao_id));
   add(kind+" razão e resumo quitam exatamente 1,00",ps.reduce((n:number,p:any)=>n+Number(p.valor),0)===1&&Number(row?.valor_pago)===1&&row?.status==="PAGO");
  }
  if(!testes.every(t=>t.passou)){await c.query("ROLLBACK");return Response.json({ok:false,total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Fixtures preservadas para correção; nenhuma limpeza foi executada."});}
  for(const f of owned){const kind=f.tipo,table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id",tag="HOMOLOG_UI78:"+session.userId+":"+kind;
   await c.query("DELETE FROM "+ledger+" p USING "+table+" a WHERE p."+fk+"=a.id AND a.id=$1 AND a.descricao=$2 AND a.observacoes=$2 AND p.registrado_por=$3 AND p.observacao=ANY($4::text[])",[f.conta_id,tag,session.userId,["HOMOLOG_UI78_"+kind+"_ENTRADA","HOMOLOG_UI78_"+kind+"_QUITACAO"]]);
   await c.query("DELETE FROM "+table+" a WHERE id=$1 AND descricao=$2 AND observacoes=$2 AND NOT EXISTS(SELECT 1 FROM "+ledger+" WHERE "+fk+"=a.id)",[f.conta_id,tag]);
   await c.query("DELETE FROM homolog_financeiro_ui78 WHERE usuario_id=$1 AND tipo=$2 AND conta_id=$3",[session.userId,kind,f.conta_id]);
   add(kind+" conta, razão e marcador próprios removidos",(await c.query("SELECT id FROM "+table+" WHERE id=$1",[f.conta_id])).rowCount===0&&(await c.query("SELECT id FROM "+ledger+" WHERE "+fk+"=$1",[f.conta_id])).rowCount===0&&(await c.query("SELECT conta_id FROM homolog_financeiro_ui78 WHERE usuario_id=$1 AND tipo=$2",[session.userId,kind])).rowCount===0);
  }
  add("Automações permanecem desligadas",await off());if(!testes.every(t=>t.passou))throw Error("Limpeza ou segurança divergente; transação revertida.");
  await c.query("COMMIT");return Response.json({ok:true,total:testes.length,aprovados:testes.length,testes,limite:"22 verificações de quitação integral e repetição após recarga nos modais. Falha HTTP 503 controlada após commit fictício; não é interrupção real de rede. Não chama banco externo, Meta ou OpenAI."});
 }catch(e){await c.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,220),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500});}finally{c.release();}
}
