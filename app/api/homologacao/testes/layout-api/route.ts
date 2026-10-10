import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {POST as aprovarLayout} from "@/app/api/processos/[id]/aprovar-layout/route";
import {randomUUID} from "crypto";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const tag="HOMOLOG_API43:"+session.userId;const client=await db.connect();let tx=false;
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 try{
  // Lock de sessão permanece durante as chamadas do handler, que usa outra conexão.
  await client.query("SELECT pg_advisory_lock(hashtext($1))",[tag]);
  const flags=async()=>{const f=(await client.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];return f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false};
  if(!await flags())throw Error("Automações devem permanecer desligadas");add("Três automações permanecem desligadas",true);
  await client.query("BEGIN");tx=true;
  const previous=(await client.query("SELECT * FROM processos WHERE origem=$1 AND vendedor_id=$2 ORDER BY numero FOR UPDATE",[tag,session.userId])).rows;
  if(previous.length){
   const oldIds=previous.map(x=>x.id);const oldClient=previous[0].cliente_id;
   const oldHist=(await client.query("SELECT * FROM processo_historico WHERE processo_id=ANY($1::uuid[])",[oldIds])).rows;
   const oldExtras=Number((await client.query("SELECT (SELECT count(*) FROM pagamentos WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM eventos_calendario WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM processo_anexos WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM processo_itens WHERE processo_id=ANY($1::uuid[])) n",[oldIds])).rows[0].n);
   const customer=(await client.query("SELECT nome FROM clientes WHERE id=$1",[oldClient])).rows[0];
   if(previous.length!==4||!/^cliente ficticio api(?:43)?$/i.test(customer?.nome||"")||previous.some(x=>x.cliente_id!==oldClient||Number(x.valor_pago)!==0||x.data_inicio_producao!==null||x.data_prevista_entrega!==null)||oldExtras!==0||oldHist.some(x=>x.tipo_evento!=="APROVACAO_LAYOUT"||x.usuario_id!==session.userId))throw Error("Fixtures anteriores com dados inesperados; preservadas");
   await client.query("DELETE FROM processo_historico WHERE processo_id=ANY($1::uuid[])",[oldIds]);
   await client.query("DELETE FROM processos WHERE id=ANY($1::uuid[]) AND origem=$2 AND vendedor_id=$3",[oldIds,tag,session.userId]);
   await client.query("DELETE FROM clientes WHERE id=$1 AND lower(nome) IN ('cliente ficticio api43','cliente ficticio api') AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[oldClient]);
  }
  const c=(await client.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('CLIENTE FICTICIO API43','TESTE API43',true) RETURNING id")).rows[0];
  const specs=[{fase:"ORCAMENTO",status:"EM_NEGOCIACAO",ativo:true},{fase:"VENDA",status:"CANCELADA",ativo:true},{fase:"VENDA",status:"LAYOUT_APROVACAO",ativo:false},{fase:"VENDA",status:"LAYOUT_APROVACAO",ativo:true}];
  const ids:string[]=[];
  for(const s of specs){const p=(await client.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,status_financeiro,valor_entrada_acordado,forma_pagamento,ativo) VALUES($1,$2,'TESTE API43',$3,$3,$4,$5,1200,0,'PENDENTE',360,'PIX',$6) RETURNING id",[c.id,session.userId,tag,s.fase,s.status,s.ativo])).rows[0];ids.push(p.id);}
  await client.query("COMMIT");tx=false;
  const call=async(id:string)=>{const r=await aprovarLayout(new Request("http://homologacao.test/layout",{method:"POST"}),{params:Promise.resolve({id})});return {status:r.status,data:await r.json()};};
  const orc=await call(ids[0]);add("Handler real rejeita aprovação em orçamento",orc.status===400&&orc.data.ok===false&&String(orc.data.erro).includes("Somente vendas"));
  const cancel=await call(ids[1]);add("Handler real rejeita pedido cancelado",cancel.status===400&&cancel.data.ok===false&&String(cancel.data.erro).includes("cancelado"));
  const inactive=await call(ids[2]);add("Handler real rejeita pedido inativo",inactive.status===400&&inactive.data.ok===false&&String(inactive.data.erro).includes("não encontrado"));
  const absent=await call(randomUUID());add("Handler real rejeita pedido inexistente",absent.status===400&&absent.data.ok===false&&String(absent.data.erro).includes("não encontrado"));
  const first=await call(ids[3]);add("Handler real aprova venda fictícia ativa",first.status===200&&first.data.ok===true&&!first.data.ja_aprovado&&Boolean(first.data.data_aprovacao_layout));
  const repeat=await call(ids[3]);add("Repetição retorna já aprovado sem nova data",repeat.status===200&&repeat.data.ok===true&&repeat.data.ja_aprovado===true&&repeat.data.data_aprovacao_layout===first.data.data_aprovacao_layout);
  await client.query("BEGIN");tx=true;
  const rows=(await client.query("SELECT * FROM processos WHERE origem=$1 AND vendedor_id=$2 FOR UPDATE",[tag,session.userId])).rows;
  const hist=(await client.query("SELECT * FROM processo_historico WHERE processo_id=ANY($1::uuid[])",[ids])).rows;
  const approved=rows.find(x=>x.id===ids[3]);
  add("Aprovação mantém data e operador originais",Boolean(approved)&&approved.layout_aprovado_por===session.userId&&new Date(approved.data_aprovacao_layout).toISOString()===first.data.data_aprovacao_layout);
  add("Histórico contém apenas uma aprovação",hist.length===1&&hist[0].processo_id===ids[3]&&hist[0].tipo_evento==="APROVACAO_LAYOUT"&&hist[0].usuario_id===session.userId);
  const extras=Number((await client.query("SELECT (SELECT count(*) FROM pagamentos WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM eventos_calendario WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM processo_anexos WHERE processo_id=ANY($1::uuid[])) n",[ids])).rows[0].n);
  add("Aprovação não altera financeiro, status, produção ou calendário",rows.length===4&&rows.every(x=>Number(x.valor_pago)===0&&x.status_financeiro==="PENDENTE"&&x.data_inicio_producao===null&&x.data_prevista_entrega===null)&&ids.every((id,i)=>rows.find(x=>x.id===id)?.status===specs[i].status)&&extras===0&&rows.filter(x=>x.id!==ids[3]).every(x=>x.data_aprovacao_layout===null));
  add("Automações seguem desligadas sem histórico WhatsApp",await flags()&&!hist.some(x=>x.tipo_evento==="WHATSAPP"));
  if(!testes.every(x=>x.passou)){await client.query("ROLLBACK");tx=false;return Response.json({ok:false,total:12,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Fixtures fictícias preservadas para investigação; nenhum envio ou pagamento."});}
  await client.query("DELETE FROM processo_historico WHERE processo_id=ANY($1::uuid[])",[ids]);
  await client.query("DELETE FROM processos WHERE id=ANY($1::uuid[]) AND origem=$2 AND vendedor_id=$3",[ids,tag,session.userId]);
  await client.query("DELETE FROM clientes WHERE id=$1 AND lower(nome) IN ('cliente ficticio api43','cliente ficticio api') AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[c.id]);
  add("Quatro processos e cliente fictícios removidos",Number((await client.query("SELECT (SELECT count(*) FROM processos WHERE id=ANY($1::uuid[]))+(SELECT count(*) FROM clientes WHERE id=$2)+(SELECT count(*) FROM processo_historico WHERE processo_id=ANY($1::uuid[])) n",[ids,c.id])).rows[0].n)===0);
  await client.query("COMMIT");tx=false;return Response.json({ok:testes.every(x=>x.passou),total:12,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Chama o handler real de aprovação de layout com sessão e quatro processos fictícios próprios, e confere rejeições, idempotência e limpeza. Não é teste de cliques; não registra pagamentos, inicia produção ou envia mensagens."});
 }catch(e){if(tx)await client.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,300)},{status:500});}
 finally{try{await client.query("SELECT pg_advisory_unlock(hashtext($1))",[tag]);}finally{client.release();}}
}
