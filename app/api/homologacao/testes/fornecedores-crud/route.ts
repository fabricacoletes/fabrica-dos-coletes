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
 const tag="HOMOLOG-SUP67-"+randomUUID(),edited=tag+" EDITADO",missing=randomUUID(),xmlKey=randomUUID();
 let id:string|undefined,xmlId:string|undefined;
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 try{
  await ensureHomologacaoCadastrosSchema();await ensureFinanceSchema();await ensurePurchaseXmlSchema();
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  const call=async(method:string,key?:string,body?:unknown)=>{
   const r=await fetch("http://127.0.0.1:"+port+"/api/fornecedores"+(key?"/"+key:""),{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:body===undefined?undefined:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
   return {status:r.status,body:await r.json().catch(()=>({}))};
  };
  if((await db.query("SELECT id FROM fornecedores WHERE id=$1",[missing])).rowCount)throw Error("Identificador inexistente inesperado.");
  add("Três automações globais desligadas",await flags());
  add("Cadastro vazio rejeitado",(await call("POST",undefined,{})).status===400);
  add("PUT rejeita identificador inválido",(await call("PUT","nao-e-uuid",{})).status===400);
  add("DELETE rejeita identificador inválido",(await call("DELETE","nao-e-uuid")).status===400);
  const created=await call("POST",undefined,{nome_razao_social:tag,nome_fantasia:"Fornecedor ficticio UI67",observacoes:tag,ativo:true});
  id=created.body.id;
  add("Fornecedor exclusivamente fictício criado",created.status===201&&created.body.ok===true&&typeof id==="string");
  if(!id)throw Error("Fixture não criada.");
  const listed=await call("GET");add("Leitura lista a fixture uma única vez",listed.status===200&&Array.isArray(listed.body.fornecedores)&&listed.body.fornecedores.filter((r:any)=>r.id===id).length===1);
  add("Edição vazia é rejeitada",(await call("PUT",id,{})).status===400);
  let row=(await db.query("SELECT * FROM fornecedores WHERE id=$1",[id])).rows[0];add("Rejeição preserva nome fictício",row?.nome_razao_social===tag&&row?.observacoes===tag);
  const update=await call("PUT",id,{nome_razao_social:edited,nome_fantasia:"Fornecedor ficticio UI67 editado",observacoes:tag,ativo:false});
  add("Edição autenticada aceita dados fictícios",update.status===200&&update.body.ok===true);
  row=(await db.query("SELECT * FROM fornecedores WHERE id=$1",[id])).rows[0];add("Nome, fantasia, observação e inativação persistem",row?.nome_razao_social===edited&&row?.nome_fantasia==="Fornecedor ficticio UI67 editado"&&row?.observacoes===tag&&row?.ativo===false);
  add("PUT de fornecedor inexistente retorna 404",(await call("PUT",missing,{nome_razao_social:tag})).status===404);
  add("DELETE de fornecedor inexistente retorna 404",(await call("DELETE",missing)).status===404);
  xmlId=(await db.query("INSERT INTO compras_xml(fornecedor_id,fornecedor_nome,chave_acesso,xml_nome,status,importado_por) VALUES($1,$2,$3,$4,'AGUARDANDO_CONFERENCIA',$5) RETURNING id",[id,edited,xmlKey,tag+".xml",session.userId])).rows[0].id;
  const blocked=await call("DELETE",id);add("Compra XML fictícia vinculada bloqueia exclusão",blocked.status===409&&blocked.body.ok===false);
  add("Bloqueio mantém fornecedor e vínculo",(await db.query("SELECT id FROM fornecedores WHERE id=$1 AND nome_razao_social=$2",[id,edited])).rowCount===1&&(await db.query("SELECT id FROM compras_xml WHERE id=$1 AND fornecedor_id=$2 AND chave_acesso=$3",[xmlId,id,xmlKey])).rowCount===1);
  await db.query("DELETE FROM compras_xml WHERE id=$1 AND fornecedor_id=$2 AND chave_acesso=$3 AND xml_nome=$4 AND xml_path IS NULL AND status='AGUARDANDO_CONFERENCIA'",[xmlId,id,xmlKey,tag+".xml"]);
  add("Metadado XML fictício próprio removido",(await db.query("SELECT id FROM compras_xml WHERE id=$1",[xmlId])).rowCount===0);
  const removed=await call("DELETE",id);add("Fornecedor sem vínculos pode ser excluído",removed.status===200&&removed.body.ok===true);
  add("Fixture fictícia não permanece no banco",(await db.query("SELECT id FROM fornecedores WHERE id=$1",[id])).rowCount===0);
  add("Automações continuam desligadas",await flags());
  return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"CRUD HTTP real sobre fornecedor fictício de identificador próprio. Compra XML é somente metadado fictício sem arquivo, itens, confirmação, estoque ou pagamento. Não testa todos os vínculos ou concorrência e não envia mensagens ou documentos fiscais."});
 }catch(e){return Response.json({ok:false,erro:String(e).slice(0,220),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500});}
 finally{
  if(xmlId&&id)await db.query("DELETE FROM compras_xml WHERE id=$1 AND fornecedor_id=$2 AND chave_acesso=$3 AND xml_nome=$4 AND xml_path IS NULL AND status='AGUARDANDO_CONFERENCIA'",[xmlId,id,xmlKey,tag+".xml"]).catch(()=>{});
  if(id)await db.query(`DELETE FROM fornecedores f WHERE f.id=$1 AND f.nome_razao_social=ANY($2::text[]) AND f.observacoes=$3
   AND NOT EXISTS(SELECT 1 FROM movimentacoes_estoque WHERE fornecedor_id=f.id)
   AND NOT EXISTS(SELECT 1 FROM contas_pagar WHERE fornecedor_id=f.id)
   AND NOT EXISTS(SELECT 1 FROM compras_xml WHERE fornecedor_id=f.id)`,[id,[tag,edited],tag]).catch(()=>{});
 }
}
