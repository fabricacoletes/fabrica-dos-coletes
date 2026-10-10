import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {POST as pay,GET as listPayments} from "@/app/api/processos/[id]/pagamentos/route";
import {GET as proof} from "@/app/api/processos/[id]/pagamentos/[pagamentoId]/comprovante/route";
import {randomUUID} from "crypto";
import {readFile,stat,unlink} from "fs/promises";
import path from "path";
export const runtime="nodejs";export const dynamic="force-dynamic";
// PNG fictício de um pixel, sem dados bancários ou pessoais.
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZuoAAAAASUVORK5CYII=","base64");
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const tag="HOMOLOG_API45:"+session.userId;const client=await db.connect();let tx=false;let customer:string|undefined;const ids:string[]=[];
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const root=process.env.UPLOAD_DIR||"/data/uploads";
 const flags=async()=>{const f=(await client.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];return f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;};
 const missingDir=async(id:string)=>{try{await stat(path.join(root,"comprovantes",id));return false;}catch(e){return (e as NodeJS.ErrnoException).code==="ENOENT";}};
 const cleanup=async()=>{
  if(!customer)return;
  await client.query("BEGIN");tx=true;
  const rows=(await client.query("SELECT * FROM processos WHERE id=ANY($1::uuid[]) FOR UPDATE",[ids])).rows;
  const payments=(await client.query("SELECT * FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids])).rows;
  const extras=Number((await client.query("SELECT (SELECT count(*) FROM processo_itens WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM processo_historico WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM eventos_calendario WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM processo_anexos WHERE processo_id=ANY($1::uuid[])) n",[ids])).rows[0].n);
  if(rows.length!==4||rows.some(p=>p.origem!==tag||p.vendedor_id!==session.userId||p.cliente_id!==customer||p.data_inicio_producao!==null||p.data_prevista_entrega!==null)||extras!==0||payments.length>1||payments.some(p=>p.processo_id!==ids[3]||p.registrado_por!==session.userId||p.observacao!==tag||Number(p.valor)!==360||p.comprovante_nome!=="comprovante-ficticio-api45.png"))throw Error("Dados fictícios com alterações inesperadas; preservados");
  for(const p of payments){const dir=path.join(root,"comprovantes",p.processo_id);if(path.dirname(p.comprovante_path)!==dir||!/^[-0-9a-f]{36}\.png$/i.test(path.basename(p.comprovante_path)))throw Error("Caminho fora da fixture");try{if(!(await readFile(p.comprovante_path)).equals(png))throw Error("Arquivo fictício alterado");await unlink(p.comprovante_path);}catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}}
  add("Arquivo de comprovante fictício removido",await Promise.all(payments.map(async p=>{try{await stat(p.comprovante_path);return false;}catch(e){return (e as NodeJS.ErrnoException).code==="ENOENT";}})).then(r=>r.every(Boolean)));
  await client.query("DELETE FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids]);
  await client.query("DELETE FROM processos WHERE id=ANY($1::uuid[]) AND origem=$2 AND vendedor_id=$3",[ids,tag,session.userId]);
  await client.query("DELETE FROM clientes WHERE id=$1 AND lower(nome) IN ('cliente ficticio api45','cliente ficticio api') AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[customer]);
  add("Quatro processos, cliente e pagamento fictícios removidos",Number((await client.query("SELECT (SELECT count(*) FROM processos WHERE id=ANY($1::uuid[]))+(SELECT count(*) FROM pagamentos WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM clientes WHERE id=$2) n",[ids,customer])).rows[0].n)===0);
  await client.query("COMMIT");tx=false;customer=undefined;
 };
 try{
  await client.query("SELECT pg_advisory_lock(hashtext($1))",[tag]);
  if(!await flags())throw Error("Automações devem permanecer desligadas");add("Três automações permanecem desligadas",true);
  if((await client.query("SELECT id FROM processos WHERE origem=$1",[tag])).rowCount)throw Error("Fixture anterior preservada: investigar antes de repetir");
  await client.query("BEGIN");tx=true;
  customer=(await client.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('CLIENTE FICTICIO API45','TESTE API45',true) RETURNING id")).rows[0].id;
  const specs=[{fase:"ORCAMENTO",status:"EM_NEGOCIACAO",ativo:true},{fase:"VENDA",status:"CANCELADA",ativo:true},{fase:"VENDA",status:"LAYOUT_APROVACAO",ativo:false},{fase:"VENDA",status:"LAYOUT_APROVACAO",ativo:true}];
  for(const s of specs)ids.push((await client.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,status_financeiro,valor_entrada_acordado,forma_pagamento,ativo) VALUES($1,$2,'TESTE API45',$3,$3,$4,$5,1200,0,'PENDENTE',360,'PIX',$6) RETURNING id",[customer,session.userId,tag,s.fase,s.status,s.ativo])).rows[0].id);
  await client.query("COMMIT");tx=false;
  const file=(name="comprovante-ficticio-api45.png",bytes:Buffer=png)=>new File([new Uint8Array(bytes)],name,{type:"image/png"});
  const call=async(id:string,f:File)=>{const form=new FormData();form.set("forma","PIX");form.set("valor","360");form.set("observacao",tag);form.set("comprovante",f);const r=await pay(new Request("http://homologacao.test/pay",{method:"POST",body:form}),{params:Promise.resolve({id})});return {status:r.status,data:await r.json()};};
  const absent=randomUUID();
  for(const [name,id] of [["orçamento",ids[0]],["venda cancelada",ids[1]],["venda inativa",ids[2]],["venda inexistente",absent]]){const r=await call(id,file());add("Handler rejeita comprovante em "+name,r.status===400&&r.data.ok===false);}
  add("Rejeições de pedido não deixam comprovantes órfãos",(await Promise.all([...ids,absent].map(missingDir))).every(Boolean));
  const mismatch=await call(ids[3],file("ficticio.html"));add("Pagamento rejeita extensão incompatível",mismatch.status===400&&mismatch.data.ok===false);
  const big=await call(ids[3],file("grande.png",Buffer.alloc(10*1024*1024+1)));add("Pagamento mantém limite de 10 MB para comprovante",big.status===400&&big.data.ok===false);
  const before=(await client.query("SELECT valor_pago,status_financeiro FROM processos WHERE id=$1",[ids[3]])).rows[0];
  add("Rejeições mantêm valor zero e nenhum pagamento",Number(before.valor_pago)===0&&before.status_financeiro==="PENDENTE"&&Number((await client.query("SELECT count(*) n FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids])).rows[0].n)===0);
  const good=await call(ids[3],file());add("Lançamento manual fictício aceita 30% com comprovante",good.status===200&&good.data.ok===true&&good.data.valor_pago===360&&good.data.status_financeiro==="PARCIAL"&&good.data.saldo===840);
  const payments=(await client.query("SELECT * FROM pagamentos WHERE processo_id=ANY($1::uuid[])",[ids])).rows;const p=payments[0];
  add("Um pagamento preserva comprovante, valor e operador",payments.length===1&&p.processo_id===ids[3]&&p.comprovante_nome==="comprovante-ficticio-api45.png"&&p.registrado_por===session.userId&&Number(p.valor)===360&&p.observacao===tag);
  if(!p)throw Error("Pagamento fictício não encontrado");
  add("PNG fictício íntegro no armazenamento do pedido",path.dirname(p.comprovante_path)===path.join(root,"comprovantes",ids[3])&&(await readFile(p.comprovante_path)).equals(png));
  const displayed=await proof(new Request("http://homologacao.test/proof"),{params:Promise.resolve({id:ids[3],pagamentoId:p.id})});add("Handler de leitura devolve bytes e tipo corretos",displayed.status===200&&displayed.headers.get("Content-Type")==="image/png"&&Buffer.from(await displayed.arrayBuffer()).equals(png));
  const other=await proof(new Request("http://homologacao.test/proof"),{params:Promise.resolve({id:ids[0],pagamentoId:p.id})});add("Comprovante não é acessível por outro processo",other.status===404);
  const listed=await listPayments(new Request("http://homologacao.test/list"),{params:Promise.resolve({id:ids[3]})});const data=await listed.json();add("Listagem autenticada mantém saldo e pagamento parcial",listed.status===200&&data.pagamentos.length===1&&data.processo.valor_pago===360&&data.processo.saldo===840&&data.processo.status_financeiro==="PARCIAL");
  const active=(await client.query("SELECT * FROM processos WHERE id=$1",[ids[3]])).rows[0];const events=Number((await client.query("SELECT (SELECT count(*) FROM eventos_calendario WHERE processo_id=ANY($1::uuid[]))+(SELECT count(*) FROM processo_historico WHERE processo_id=ANY($1::uuid[])) n",[ids])).rows[0].n);
  add("Comprovante não aprova layout nem inicia produção ou entrega",active.status==="LAYOUT_APROVACAO"&&active.data_aprovacao_layout===null&&active.data_inicio_producao===null&&active.data_prevista_entrega===null&&events===0);
  add("Entrada negociada de 30% permanece sem exigência de 60%",Number(active.valor_total)===1200&&Number(active.valor_entrada_acordado)===360&&Number(active.valor_pago)===360&&active.fase==="VENDA");
  add("Automações seguem desligadas sem envio WhatsApp",await flags()&&events===0);
  await cleanup();
  return Response.json({ok:testes.every(t=>t.passou),total:20,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Chama handlers reais com sessão e quatro processos fictícios próprios. Lançamento manual de R$ 360, PNG sem valor bancário, leitura e limpeza; não comprova recebimento bancário, persistência após redeploy nem cliques na interface. Não registra pagamentos operacionais, inicia produção ou envia mensagens."});
 }catch(e){if(tx){await client.query("ROLLBACK");tx=false;}let erro=String(e);if(customer){try{await cleanup();}catch(cleanError){if(tx){await client.query("ROLLBACK");tx=false;}erro+="; limpeza: "+String(cleanError);}}return Response.json({ok:false,erro:erro.slice(0,500),total:20,aprovados:testes.filter(t=>t.passou).length,testes},{status:500});}
 finally{try{await client.query("SELECT pg_advisory_unlock(hashtext($1))",[tag]);}finally{client.release();}}
}
