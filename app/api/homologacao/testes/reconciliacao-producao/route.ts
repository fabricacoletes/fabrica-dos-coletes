import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {ensureProcessLifecycleSchema} from "@/lib/ensure-process-lifecycle-schema";
import {iniciarProducaoProcesso} from "@/lib/production-start";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 await ensureProcessLifecycleSchema();
 const tag="HOMOLOG_SEC51:"+session.userId,client=await db.connect();let locked=false,id:string|undefined,tx=false;const temporaryIds:string[]=[];
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const clean=async()=>{
  if(!id)return;
  const own=(await client.query("SELECT id FROM processos WHERE id=$1 AND origem=$2 AND vendedor_id=$3 AND cliente_id IS NULL",[id,tag,session.userId])).rows;
  if(!own.length)return;
  await client.query("BEGIN");
  try{
   await client.query("DELETE FROM pagamentos WHERE processo_id=$1 AND observacao='HOMOLOG_SEC51' AND registrado_por=$2",[id,session.userId]);
   await client.query("DELETE FROM eventos_calendario WHERE processo_id=$1",[id]);await client.query("DELETE FROM processo_historico WHERE processo_id=$1",[id]);
   await client.query("DELETE FROM processos WHERE id=$1 AND origem=$2 AND vendedor_id=$3 AND cliente_id IS NULL",[id,tag,session.userId]);await client.query("COMMIT");
  }catch(e){await client.query("ROLLBACK");throw e;}
 };
 try{
  await client.query("SELECT pg_advisory_lock(hashtext($1))",[tag]);locked=true;
  const f=(await client.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;if(!off)throw Error("Automações devem permanecer desligadas");add("Chave Geral, IA e follow-ups desligados",off);
  if(Number((await client.query("SELECT count(*) n FROM processos WHERE origem=$1",[tag])).rows[0].n))throw Error("Fixture anterior preservada; investigar antes de repetir");
  id=(await client.query("INSERT INTO processos(vendedor_id,equipe_empresa,origem,fase,status,valor_total,valor_pago,valor_entrada_acordado,forma_pagamento,status_financeiro,ativo) VALUES($1,'TESTE FICTICIO SEC51',$2,'VENDA','LAYOUT_APROVACAO',1200,360,360,'PIX','PARCIAL',true) RETURNING id",[session.userId,tag])).rows[0].id;
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta local inválida");
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível");
  const call=async(method:"POST"|"PATCH",status:string)=>{
   const url=method==="POST"?`/api/processos/${id}/status`:`/api/vendas/${id}`;
   const r=await fetch(`http://127.0.0.1:${port}`+url,{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:JSON.stringify({status}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
   const d=await r.json().catch(()=>({}));return {status:r.status,erro:String(d.erro||"")};
  };
  for(const method of ["POST","PATCH"] as const){const r=await call(method,"PRENSA");add(`${method} bloqueia produção com resumo sem pagamentos`,r.status===400&&/financeiros divergentes/i.test(r.erro));}
  await client.query("UPDATE processos SET status='MATERIAL_EM_LOJA',valor_pago=1200,status_financeiro='PAGO' WHERE id=$1 AND origem=$2",[id,tag]);
  for(const method of ["POST","PATCH"] as const){const r=await call(method,"ENTREGUE");add(`${method} bloqueia entrega com quitação apenas no resumo`,r.status===400&&/financeiros divergentes/i.test(r.erro));}
  await client.query("INSERT INTO pagamentos(processo_id,forma,valor,observacao,registrado_por) VALUES($1,'PIX',1200,'HOMOLOG_SEC51',$2)",[id,session.userId]);
  await client.query("UPDATE processos SET status='CANCELADA' WHERE id=$1 AND origem=$2",[id,tag]);
  for(const method of ["POST","PATCH"] as const){const r=await call(method,"PRENSA");add(`${method} bloqueia pedido cancelado mesmo quitado`,r.status===400&&/cancelado/i.test(r.erro));}
  const state=(await client.query("SELECT status,data_inicio_producao,data_aprovacao_layout,data_prevista_entrega,estoque_baixado_em FROM processos WHERE id=$1",[id])).rows[0];
  const effects=Number((await client.query("SELECT (SELECT count(*) FROM eventos_calendario WHERE processo_id=$1)+(SELECT count(*) FROM processo_historico WHERE processo_id=$1) n",[id])).rows[0].n);
  add("Rejeições HTTP não criam produção, calendário ou histórico",state.status==="CANCELADA"&&state.data_inicio_producao===null&&state.data_aprovacao_layout===null&&state.data_prevista_entrega===null&&state.estoque_baixado_em===null&&effects===0);
  if(!testes.every(t=>t.passou))throw Error("Rejeição HTTP falhou; interrompido antes dos casos positivos");
  await client.query("BEGIN");tx=true;
  await client.query(`
   CREATE TEMP TABLE pagamentos(processo_id uuid,forma text,valor numeric(12,2));
   CREATE TEMP TABLE estoque(produto_id uuid PRIMARY KEY,quantidade_atual numeric NOT NULL,atualizado_em timestamptz);
   CREATE TEMP TABLE movimentacoes_estoque(id uuid DEFAULT gen_random_uuid(),produto_id uuid,tipo text,quantidade numeric,fornecedor_id uuid,valor numeric,usuario_id uuid,observacao text);
   CREATE TEMP TABLE eventos_calendario(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),titulo text,tipo text,data_inicio timestamptz,data_fim timestamptz,descricao text,cliente_id uuid,processo_id uuid,origem text,concluido boolean,ativo boolean,criado_em timestamptz DEFAULT now(),atualizado_em timestamptz DEFAULT now());
   CREATE TEMP TABLE processo_historico(processo_id uuid,tipo_evento text,descricao text,usuario_id uuid,dados_novos jsonb);
  `);
  const product=(await client.query("SELECT id FROM produtos WHERE codigo='TEST-9001'")).rows[0];if(!product)throw Error("Produto fictício ausente");
  const p=(await client.query("INSERT INTO processos(equipe_empresa,origem,fase,status,valor_total,valor_pago,valor_entrada_acordado,forma_pagamento,status_financeiro,ativo,data_aprovacao_layout) VALUES('TESTE TEMP SEC51',$1,'VENDA','LAYOUT_APROVACAO',1200,300,360,'PIX','PARCIAL',true,now()) RETURNING id",[tag+":temp"])).rows[0];temporaryIds.push(p.id);
  await client.query("INSERT INTO processo_itens(processo_id,produto_id,descricao,quantidade,valor_unitario,subtotal) VALUES($1,$2,'ITEM FICTICIO SEC51',2,60,120)",[p.id,product.id]);
  await client.query("INSERT INTO estoque(produto_id,quantidade_atual) VALUES($1,8)",[product.id]);await client.query("INSERT INTO pagamentos(processo_id,forma,valor) VALUES($1,'PIX',300)",[p.id]);
  const rejects=async(action:()=>Promise<any>,pattern:RegExp)=>{await client.query("SAVEPOINT esperado");let rejected=false;try{await action();}catch(e){rejected=pattern.test(String(e));}finally{await client.query("ROLLBACK TO SAVEPOINT esperado");await client.query("RELEASE SAVEPOINT esperado");}return rejected;};
  add("Rotina real bloqueia R$ 300 abaixo da entrada PIX minima de R$ 720 (60%)",await rejects(()=>iniciarProducaoProcesso(client,p.id,session.userId),/Pagamento insuficiente/));
  await client.query("UPDATE processos SET valor_pago=720 WHERE id=$1",[p.id]);await client.query("UPDATE pagamentos SET valor=720 WHERE processo_id=$1",[p.id]);
  const started=await iniciarProducaoProcesso(client,p.id,session.userId);
  const stock=Number((await client.query("SELECT quantidade_atual FROM estoque WHERE produto_id=$1",[product.id])).rows[0].quantidade_atual);
  add("Entrada PIX registrada de 60% inicia rotina real em tabelas temporárias",started.ok===true&&stock===6&&Number((await client.query("SELECT count(*) n FROM eventos_calendario WHERE processo_id=$1",[p.id])).rows[0].n)===1);
  const again=await iniciarProducaoProcesso(client,p.id,session.userId);
  add("Segundo início não duplica estoque ou calendário",again.ja_iniciado===true&&Number((await client.query("SELECT count(*) n FROM movimentacoes_estoque")).rows[0].n)===1&&Number((await client.query("SELECT count(*) n FROM eventos_calendario WHERE processo_id=$1",[p.id])).rows[0].n)===1);
  const zero=(await client.query("INSERT INTO processos(equipe_empresa,origem,fase,status,valor_total,valor_pago,valor_entrada_acordado,forma_pagamento,status_financeiro,ativo,data_aprovacao_layout) VALUES('TESTE ZERO SEC51',$1,'VENDA','LAYOUT_APROVACAO',1200,0,360,'PIX','PENDENTE',true,now()) RETURNING id",[tag+":temp"])).rows[0];temporaryIds.push(zero.id);
  add("Opção ignorar financeiro não libera produção sem entrada",await rejects(()=>iniciarProducaoProcesso(client,zero.id,session.userId,{ignorarFinanceiro:true}),/Pagamento insuficiente/));
  await client.query("UPDATE processos SET valor_pago=360 WHERE id=$1",[zero.id]);
  add("Rotina direta rejeita divergência entre resumo e pagamentos",await rejects(()=>iniciarProducaoProcesso(client,zero.id,session.userId),/financeiros divergentes/));
  await client.query("INSERT INTO pagamentos(processo_id,forma,valor) VALUES($1,'PIX',360)",[zero.id]);await client.query("UPDATE processos SET status='CANCELADA' WHERE id=$1",[zero.id]);
  add("Rotina direta bloqueia cancelado com entrada registrada",await rejects(()=>iniciarProducaoProcesso(client,zero.id,session.userId),/cancelado/));
  await client.query("ROLLBACK");tx=false;
  await clean();
  const residual=Number((await client.query("SELECT (SELECT count(*) FROM processos WHERE id=ANY($1::uuid[]))+(SELECT count(*) FROM pagamentos WHERE processo_id=$2)+(SELECT count(*) FROM eventos_calendario WHERE processo_id=$2)+(SELECT count(*) FROM processo_historico WHERE processo_id=$2) n",[[id,...temporaryIds],id])).rows[0].n);
  add("Rollback e limpeza removem todos os dados fictícios próprios",residual===0);
  return Response.json({ok:testes.length===15&&testes.every(t=>t.passou),total:15,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Seis rejeições pelos handlers HTTP reais em pedido fictício; casos positivos pela rotina real com pagamentos, estoque, calendário e histórico temporários e rollback. Não confirma recebimento bancário, não movimenta estoque definitivo nem envia mensagens. Limpeza restrita à fixture própria."});
 }catch(e){return Response.json({ok:false,total:15,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e).slice(0,250)},{status:500});}
 finally{if(tx)await client.query("ROLLBACK").catch(()=>{});await clean().catch(()=>{});if(locked)await client.query("SELECT pg_advisory_unlock(hashtext($1))",[tag]).catch(()=>{});client.release();}
}
