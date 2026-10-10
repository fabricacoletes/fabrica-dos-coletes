import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {paymentRequestHash} from "@/lib/payment-idempotency";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const {acao}=await request.json().catch(()=>({}));if(!["preparar","parcial","verificar"].includes(acao))return Response.json({ok:false,erro:"Ação inválida"},{status:400});
 const tag="HOMOLOG_UI57:"+session.userId,c=await db.connect();let tx=false;
 try{
  await c.query("BEGIN");tx=true;await c.query("SELECT pg_advisory_xact_lock(hashtext($1))",[tag]);
  const f=(await c.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;if(!off)throw Error("Automações devem permanecer desligadas");
  let rows=(await c.query("SELECT * FROM processos WHERE origem=$1 AND vendedor_id=$2 FOR UPDATE",[tag,session.userId])).rows;
  if(rows.length>1)throw Error("Mais de uma fixture encontrada");
  if(acao==="preparar"){
   if(!rows.length){
    const customer=(await c.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('Cliente Ficticio UI57','Teste UI57',true) RETURNING id")).rows[0];
    rows=(await c.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,status_financeiro,valor_entrada_acordado,forma_pagamento,ativo) VALUES($1,$2,'Teste UI57',$3,$3,'VENDA','LAYOUT_APROVACAO',1000,0,'PENDENTE',300,'PIX',true) RETURNING *",[customer.id,session.userId,tag])).rows;
   }
   await c.query("COMMIT");tx=false;return Response.json({ok:true,numero:rows[0].numero,limite:"Abra Teste UI57 em Vendas. Registre Pix fictício 300 com observação HOMOLOG_UI57_ENTRADA, sem arquivo. Confira entrada parcial no painel. No mesmo modal registre Pix fictício 700 com HOMOLOG_UI57_QUITACAO, sem arquivo. Feche/reabra e confira dois pagamentos e saldo zero. Volte para quatorze verificações e limpeza."});
  }
  if(rows.length!==1)throw Error("Prepare primeiro a venda fictícia");const row=rows[0];
  const customer=(await c.query("SELECT * FROM clientes WHERE id=$1",[row.cliente_id])).rows[0];
  const payments=(await c.query("SELECT * FROM pagamentos WHERE processo_id=$1 ORDER BY criado_em,id",[row.id])).rows;
  const extras=Number((await c.query("SELECT (SELECT count(*) FROM processo_itens WHERE processo_id=$1)+(SELECT count(*) FROM processo_historico WHERE processo_id=$1)+(SELECT count(*) FROM processo_anexos WHERE processo_id=$1)+(SELECT count(*) FROM eventos_calendario WHERE processo_id=$1) n",[row.id])).rows[0].n);
  const uuid=(v:unknown)=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
  const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
  if(acao==="parcial"){
   add("Um Pix manual de 300 com chave UUID",payments.length===1&&Number(payments[0].valor)===300&&uuid(payments[0].solicitacao_id)&&payments[0].observacao==="HOMOLOG_UI57_ENTRADA");
   add("Entrada registrada de 30% e saldo 700",Number(row.valor_pago)===300&&Number(row.valor_entrada_acordado)===300&&row.status_financeiro==="PARCIAL"&&Number(row.valor_total)-Number(row.valor_pago)===700);
   add("Sem anexos, histórico, produção ou aprovação",extras===0&&row.data_inicio_producao===null&&row.data_aprovacao_layout===null);
   add("Três automações desligadas",off);
   await c.query("COMMIT");tx=false;return Response.json({ok:testes.every(t=>t.passou),total:4,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Checkpoint intermediário, não uma nova bateria. Registre o Pix fictício de 700 no mesmo modal, sem arquivo, com HOMOLOG_UI57_QUITACAO."});
  }
  const entry=payments.find(p=>p.observacao==="HOMOLOG_UI57_ENTRADA"),last=payments.find(p=>p.observacao==="HOMOLOG_UI57_QUITACAO");
  add("Três automações desligadas",off);
  add("Pedido e cliente fictícios próprios preservados",customer?.nome==="Cliente Ficticio UI57"&&row.equipe_empresa==="Teste UI57"&&row.origem===tag&&row.vendedor_id===session.userId&&row.ativo===true);
  add("Exatamente dois pagamentos após cliques e reabertura",payments.length===2);
  add("Entrada manual de 300 registrada uma vez",payments.filter(p=>p.observacao==="HOMOLOG_UI57_ENTRADA").length===1&&Number(entry?.valor)===300&&entry?.forma==="PIX");
  add("Quitação manual de 700 registrada uma vez",payments.filter(p=>p.observacao==="HOMOLOG_UI57_QUITACAO").length===1&&Number(last?.valor)===700&&last?.forma==="PIX");
  add("Interface envia UUID válido em cada operação",payments.length===2&&payments.every(p=>uuid(p.solicitacao_id)));
  add("Operações distintas recebem chaves distintas",Boolean(entry?.solicitacao_id)&&Boolean(last?.solicitacao_id)&&entry.solicitacao_id!==last.solicitacao_id);
  add("Impressões correspondem aos dados dos formulários",entry?.solicitacao_hash===await paymentRequestHash("PIX",300,1,"HOMOLOG_UI57_ENTRADA",null)&&last?.solicitacao_hash===await paymentRequestHash("PIX",700,1,"HOMOLOG_UI57_QUITACAO",null));
  add("Operador autenticado preservado nos dois registros",payments.length===2&&payments.every(p=>p.registrado_por===session.userId));
  add("Resumo financeiro corresponde ao razão de pagamentos",Number(row.valor_total)===1000&&Number(row.valor_pago)===1000&&payments.reduce((s,p)=>s+Number(p.valor),0)===1000&&row.status_financeiro==="PAGO");
  add("Entrada negociada permanece 30%, sem exigir 60%",Number(row.valor_entrada_acordado)===300);
  add("Nenhum arquivo, item, anexo, evento ou histórico criado",extras===0&&payments.every(p=>p.comprovante_path===null&&p.comprovante_nome===null));
  add("Layout, produção e entrega não avançam pelo pagamento",row.fase==="VENDA"&&row.status==="LAYOUT_APROVACAO"&&row.data_inicio_producao===null&&row.data_aprovacao_layout===null&&row.data_prevista_entrega===null);
  if(!testes.every(t=>t.passou)){await c.query("ROLLBACK");tx=false;return Response.json({ok:false,total:14,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Fixture preservada para investigar; nenhuma limpeza."});}
  await c.query("DELETE FROM pagamentos WHERE processo_id=$1",[row.id]);await c.query("DELETE FROM processos WHERE id=$1 AND origem=$2 AND vendedor_id=$3",[row.id,tag,session.userId]);
  await c.query("DELETE FROM clientes WHERE id=$1 AND nome='Cliente Ficticio UI57' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[row.cliente_id]);
  add("Cliente, pedido e dois pagamentos próprios removidos",Number((await c.query("SELECT (SELECT count(*) FROM pagamentos WHERE processo_id=$1)+(SELECT count(*) FROM processos WHERE id=$1)+(SELECT count(*) FROM clientes WHERE id=$2) n",[row.id,row.cliente_id])).rows[0].n)===0);
  await c.query("COMMIT");tx=false;return Response.json({ok:testes.every(t=>t.passou),total:14,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Quatorze verificações de persistência e limpeza depois de dois pagamentos fictícios manuais pela interface. Exige observar a reabertura e os dois registros. Confere chaves distintas e impressão dos formulários, sem identificar recebimento bancário ou testar perda real de rede. Sem arquivo, produção ou mensagens."});
 }catch(e){if(tx)await c.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,300)},{status:500});}finally{c.release();}
}
