import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "crypto";
import {ensureHomologacaoCadastrosSchema} from "@/lib/ensure-homologacao-cadastros-schema";
import {ensureFinanceSchema} from "@/lib/ensure-finance-schema";
import {ensurePurchaseXmlSchema} from "@/lib/ensure-purchase-xml-schema";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const flags=async()=>{const f=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];return f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;};
 if(!await flags())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 const tag="HOMOLOG-SUP68-"+randomUUID();
 let id:string|undefined,produto:string|undefined,mov:string|undefined,conta:string|undefined;
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const cleanConta=async()=>{if(conta&&id)await db.query("DELETE FROM contas_pagar c WHERE c.id=$1 AND c.fornecedor_id=$2 AND c.descricao=$3 AND c.valor_pago=0 AND NOT EXISTS(SELECT 1 FROM pagamentos_contas_pagar p WHERE p.conta_pagar_id=c.id)",[conta,id,tag]);};
 const cleanMov=async()=>{if(mov&&id&&produto)await db.query("DELETE FROM movimentacoes_estoque WHERE id=$1 AND fornecedor_id=$2 AND produto_id=$3 AND observacao=$4 AND quantidade=1 AND valor=0",[mov,id,produto,tag]);};
 try{
  await ensureHomologacaoCadastrosSchema();await ensureFinanceSchema();await ensurePurchaseXmlSchema();
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  const call=async(method:string,key?:string,body?:unknown)=>{
   const r=await fetch("http://127.0.0.1:"+port+"/api/fornecedores"+(key?"/"+key:""),{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:body===undefined?undefined:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
   return {status:r.status,body:await r.json().catch(()=>({}))};
  };
  add("Automações desligadas no início",await flags());
  const created=await call("POST",undefined,{nome_razao_social:tag,observacoes:tag,ativo:true});id=created.body.id;
  add("Fornecedor fictício próprio criado",created.status===201&&created.body.ok===true&&typeof id==="string");if(!id)throw Error("Fixture ausente.");
  conta=(await db.query("INSERT INTO contas_pagar(fornecedor_id,descricao,valor,valor_pago,status) VALUES($1,$2,1,0,'PENDENTE') RETURNING id",[id,tag])).rows[0].id;
  add("Obrigação fictícia criada sem pagamento",(await db.query("SELECT id FROM contas_pagar WHERE id=$1 AND fornecedor_id=$2 AND descricao=$3 AND valor_pago=0",[conta,id,tag])).rowCount===1);
  const ap=await call("DELETE",id);add("Vínculo exclusivo de contas a pagar bloqueia exclusão",ap.status===409&&ap.body.ok===false);
  add("Fornecedor preservado após bloqueio financeiro",(await db.query("SELECT id FROM fornecedores WHERE id=$1 AND observacoes=$2",[id,tag])).rowCount===1);
  add("Obrigação preservada após bloqueio",(await db.query("SELECT id FROM contas_pagar WHERE id=$1 AND fornecedor_id=$2",[conta,id])).rowCount===1);
  await cleanConta();add("Obrigação própria removida",(await db.query("SELECT id FROM contas_pagar WHERE id=$1",[conta])).rowCount===0);
  produto=(await db.query("INSERT INTO produtos(codigo,nome,preco,tamanho,unidade,ativo) VALUES($1,$2,0,'FICTICIO','UN',false) RETURNING id",[tag,tag])).rows[0].id;
  mov=(await db.query("INSERT INTO movimentacoes_estoque(produto_id,tipo,quantidade,fornecedor_id,valor,usuario_id,observacao) VALUES($1,'ENTRADA',1,$2,0,$3,$4) RETURNING id",[produto,id,session.userId,tag])).rows[0].id;
  add("Metadado de movimento próprio criado",(await db.query("SELECT id FROM movimentacoes_estoque WHERE id=$1 AND fornecedor_id=$2 AND observacao=$3",[mov,id,tag])).rowCount===1);
  add("Produto fictício não possui saldo de estoque",(await db.query("SELECT produto_id FROM estoque WHERE produto_id=$1",[produto])).rowCount===0);
  const stock=await call("DELETE",id);add("Vínculo exclusivo de estoque bloqueia exclusão",stock.status===409&&stock.body.ok===false);
  add("Fornecedor preservado após bloqueio de estoque",(await db.query("SELECT id FROM fornecedores WHERE id=$1 AND observacoes=$2",[id,tag])).rowCount===1);
  add("Movimento preservado após bloqueio",(await db.query("SELECT id FROM movimentacoes_estoque WHERE id=$1 AND fornecedor_id=$2",[mov,id])).rowCount===1);
  await cleanMov();add("Metadado próprio removido",(await db.query("SELECT id FROM movimentacoes_estoque WHERE id=$1",[mov])).rowCount===0);
  await db.query("DELETE FROM produtos p WHERE p.id=$1 AND p.codigo=$2 AND p.nome=$2 AND p.ativo=false AND NOT EXISTS(SELECT 1 FROM movimentacoes_estoque WHERE produto_id=p.id) AND NOT EXISTS(SELECT 1 FROM estoque WHERE produto_id=p.id)",[produto,tag]);
  add("Produto próprio removido",(await db.query("SELECT id FROM produtos WHERE id=$1",[produto])).rowCount===0);
  const removed=await call("DELETE",id);add("Fornecedor liberado após remoção dos vínculos",removed.status===200&&removed.body.ok===true);
  add("Fornecedor próprio removido",(await db.query("SELECT id FROM fornecedores WHERE id=$1",[id])).rowCount===0);
  add("Automações permanecem desligadas",await flags());
  return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Vínculos fictícios de exclusão via HTTP real. Não movimenta saldo, não registra pagamentos, não testa concorrência ou CRUD completo de estoque/financeiro."});
 }catch(e){return Response.json({ok:false,erro:String(e).slice(0,220),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500});}
 finally{
  await cleanConta().catch(()=>{});await cleanMov().catch(()=>{});
  if(produto)await db.query("DELETE FROM produtos p WHERE p.id=$1 AND p.codigo=$2 AND p.nome=$2 AND p.ativo=false AND NOT EXISTS(SELECT 1 FROM movimentacoes_estoque WHERE produto_id=p.id) AND NOT EXISTS(SELECT 1 FROM estoque WHERE produto_id=p.id)",[produto,tag]).catch(()=>{});
  if(id)await db.query("DELETE FROM fornecedores f WHERE f.id=$1 AND f.observacoes=$2 AND f.nome_razao_social=$2 AND NOT EXISTS(SELECT 1 FROM contas_pagar WHERE fornecedor_id=f.id) AND NOT EXISTS(SELECT 1 FROM movimentacoes_estoque WHERE fornecedor_id=f.id) AND NOT EXISTS(SELECT 1 FROM compras_xml WHERE fornecedor_id=f.id)",[id,tag]).catch(()=>{});
 }
}
