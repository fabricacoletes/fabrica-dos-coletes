import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {readFile,unlink,access} from "fs/promises";
import {createHash} from "crypto";
import path from "path";
export const runtime="nodejs";export const dynamic="force-dynamic";
const expectedHash="66c5148250add5262bab1985630ac5b7afa2c0107606309976d80d94059ea7f8";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const {acao}=await request.json().catch(()=>({}));if(!["preparar","anexo","verificar","limpar-ausente"].includes(acao))return Response.json({ok:false,erro:"Ação inválida"},{status:400});
 const tag="HOMOLOG_UI42:"+session.userId;const client=await db.connect();let tx=false;
 try{
  await client.query("BEGIN");tx=true;await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[tag]);
  const flags=(await client.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=flags?.automacao_ativa===false&&flags?.fluxo_ia_ativo===false&&flags?.followups_ativos===false;if(!off)throw Error("Automações devem permanecer desligadas");
  let p=(await client.query("SELECT * FROM processos WHERE origem=$1 AND vendedor_id=$2 FOR UPDATE",[tag,session.userId])).rows;
  if(p.length>1)throw Error("Mais de uma fixture encontrada");
  if(acao==="preparar"){
   if(!p.length){
    const produto=(await client.query("SELECT id FROM produtos WHERE codigo='TEST-9001'")).rows[0];if(!produto)throw Error("Produto fictício ausente");
    const c=(await client.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('CLIENTE FICTICIO UI42','TESTE UI42',true) RETURNING id")).rows[0];
    const novo=(await client.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,valor_entrada_acordado,forma_pagamento,ativo) VALUES($1,$2,'TESTE UI42',$3,$3,'VENDA','LAYOUT_APROVACAO',1200,0,360,'PIX',true) RETURNING *",[c.id,session.userId,tag])).rows[0];p=[novo];
    await client.query("INSERT INTO processo_itens(processo_id,produto_id,descricao,quantidade,valor_unitario,subtotal) VALUES($1,$2,'CAMISA FICTICIA UI42',20,60,1200)",[novo.id,produto.id]);
    await client.query("INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos) VALUES($1,'HOMOLOG_UI42','Fixture fictícia para anexos e layout',$2,$3)",[novo.id,session.userId,{numeroOriginal:novo.numero}]);
   }
   await client.query("COMMIT");tx=false;return Response.json({ok:true,preparado:true,id:p[0].id,numero:p[0].numero,limite:"Abra esta venda fictícia em Vendas → Arquivos. Anexe layout-ficticio-ui42.png como Layout, observação HOMOLOG_UI42_ANEXO. Reabra e abra o arquivo. Confira o checkpoint de anexo antes de aprovar manualmente o layout. Reabra a venda e volte para verificar/limpar. Não registre pagamentos."});
  }
  if(!p.length)throw Error("Prepare primeiro a venda fictícia");const row=p[0];
  const h=(await client.query("SELECT tipo_evento,usuario_id,dados_novos FROM processo_historico WHERE processo_id=$1",[row.id])).rows;
  const a=(await client.query("SELECT * FROM processo_anexos WHERE processo_id=$1",[row.id])).rows;
  const pagos=Number((await client.query("SELECT count(*) n FROM pagamentos WHERE processo_id=$1",[row.id])).rows[0].n);
  const eventos=Number((await client.query("SELECT count(*) n FROM eventos_calendario WHERE processo_id=$1",[row.id])).rows[0].n);
  const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
  const anexo=a[0];const metadata=a.length===1&&anexo.nome_arquivo==="layout-ficticio-ui42.png"&&anexo.mime_type==="image/png"&&anexo.categoria==="LAYOUT"&&anexo.observacao==="HOMOLOG_UI42_ANEXO"&&anexo.enviado_por===session.userId;
  const dir=path.resolve(process.env.UPLOAD_DIR||"/data/uploads","processos",row.id);
  const file=anexo?path.resolve(anexo.arquivo_path):"";
  const own=metadata&&path.dirname(file)===dir&&/^[0-9a-f-]{36}\.png$/i.test(path.basename(file));
  if(!own)throw Error("Anexo ausente ou inesperado; fixture preservada");
  if(acao==="limpar-ausente"){
   // Recuperação exclusiva da fixture perdida no primeiro redeploy sem volume.
   let missing=false;try{await access(file)}catch(e:any){if(e.code!=="ENOENT")throw e;missing=true;}
   if(!missing||pagos!==0||eventos!==0||Number(row.valor_pago)!==0||row.status!=="LAYOUT_APROVACAO"||row.data_inicio_producao!==null||row.data_prevista_entrega!==null||!h.some(x=>x.tipo_evento==="HOMOLOG_CHECK_ANEXO"&&x.dados_novos?.hash===expectedHash&&x.dados_novos?.anexoId===anexo.id)||h.some(x=>!['HOMOLOG_UI42','HOMOLOG_CHECK_ANEXO','APROVACAO_LAYOUT'].includes(x.tipo_evento)))throw Error("Limpeza de arquivo ausente não autorizada para esta fixture");
   await client.query("DELETE FROM processo_anexos WHERE id=$1 AND processo_id=$2",[anexo.id,row.id]);
   await client.query("DELETE FROM processo_historico WHERE processo_id=$1",[row.id]);
   await client.query("DELETE FROM processo_itens WHERE processo_id=$1",[row.id]);
   await client.query("DELETE FROM processos WHERE id=$1 AND origem=$2 AND vendedor_id=$3",[row.id,tag,session.userId]);
   await client.query("DELETE FROM clientes WHERE id=$1 AND lower(nome) LIKE 'cliente ficticio ui%' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[row.cliente_id]);
   await client.query("COMMIT");tx=false;return Response.json({ok:true,limite:"Fixture com arquivo comprovadamente ausente removida, sem contar aprovação da etapa. Prepare novamente e repita upload, checkpoint e aprovação com o volume persistente."});
  }
  const digest=createHash("sha256").update(await readFile(file)).digest("hex");
  if(acao==="anexo"){
   add("Upload preserva nome, categoria, observação e operador",metadata);
   add("Arquivo armazenado corresponde ao PNG fictício",digest===expectedHash);
   add("Anexar não aprova layout nem inicia produção",row.data_aprovacao_layout===null&&row.status==="LAYOUT_APROVACAO"&&row.data_inicio_producao===null&&row.data_prevista_entrega===null&&eventos===0);
   add("Anexar não registra pagamento",pagos===0&&Number(row.valor_pago)===0&&row.status_financeiro==="PENDENTE");
   const ok=testes.every(x=>x.passou);
   if(ok&&!h.some(x=>x.tipo_evento==="HOMOLOG_CHECK_ANEXO"))await client.query("INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos) VALUES($1,'HOMOLOG_CHECK_ANEXO','Checkpoint do upload fictício',$2,$3)",[row.id,session.userId,{anexoId:anexo.id,hash:digest}]);
   await client.query("COMMIT");tx=false;return Response.json({ok,total:4,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Checkpoint sem limpeza. Somente observação do upload feito pela interface; nenhum pagamento ou aprovação automática."});
  }
  const approvals=h.filter(x=>x.tipo_evento==="APROVACAO_LAYOUT");
  add("Checkpoint comprova upload sem aprovação automática",h.some(x=>x.tipo_evento==="HOMOLOG_CHECK_ANEXO"&&x.dados_novos?.anexoId===anexo.id));
  add("Um anexo com nome, categoria, observação e operador corretos",metadata);
  add("PNG fictício íntegro no armazenamento do pedido",digest===expectedHash);
  add("Numeração original preservada",String(row.numero)===String(h.find(x=>x.tipo_evento==="HOMOLOG_UI42")?.dados_novos?.numeroOriginal));
  add("Aprovação manual persistida com operador",Boolean(row.data_aprovacao_layout)&&row.layout_aprovado_por===session.userId);
  add("Um evento de aprovação de layout no histórico",approvals.length===1&&approvals[0].usuario_id===session.userId&&new Date(approvals[0].dados_novos?.data_aprovacao_layout).getTime()===new Date(row.data_aprovacao_layout).getTime());
  add("Anexo e aprovação não registraram pagamentos",pagos===0&&Number(row.valor_pago)===0&&Number(row.valor_total)===1200&&row.status_financeiro==="PENDENTE");
  add("Aprovação não iniciou produção nem prazo",row.fase==="VENDA"&&row.status==="LAYOUT_APROVACAO"&&row.data_inicio_producao===null&&row.data_prevista_entrega===null);
  add("Nenhum evento de entrega foi criado",eventos===0);
  add("Automações desligadas e nenhum aviso WhatsApp",off&&!h.some(x=>x.tipo_evento==="WHATSAPP"));
  if(!testes.every(x=>x.passou)){await client.query("ROLLBACK");tx=false;return Response.json({ok:false,total:12,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Fixture preservada para investigar; nenhum arquivo removido."});}
  // Remove somente o arquivo exato cuja origem, nome, operador, diretório e hash foram conferidos.
  await unlink(file);let exists=true;try{await access(file)}catch(e:any){if(e.code!=="ENOENT")throw e;exists=false;}
  add("Arquivo fictício removido do armazenamento",!exists);
  await client.query("DELETE FROM processo_anexos WHERE id=$1 AND processo_id=$2",[anexo.id,row.id]);
  await client.query("DELETE FROM processo_historico WHERE processo_id=$1",[row.id]);
  await client.query("DELETE FROM processo_itens WHERE processo_id=$1",[row.id]);
  await client.query("DELETE FROM processos WHERE id=$1 AND origem=$2",[row.id,tag]);
  await client.query("DELETE FROM clientes WHERE id=$1 AND lower(nome) LIKE 'cliente ficticio ui%' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[row.cliente_id]);
  add("Venda, cliente, itens, histórico e anexo fictícios removidos",Number((await client.query("SELECT (SELECT count(*) FROM processos WHERE id=$1)+(SELECT count(*) FROM clientes WHERE id=$2)+(SELECT count(*) FROM processo_anexos WHERE processo_id=$1)+(SELECT count(*) FROM processo_itens WHERE processo_id=$1)+(SELECT count(*) FROM processo_historico WHERE processo_id=$1) n",[row.id,row.cliente_id])).rows[0].n)===0);
  await client.query("COMMIT");tx=false;return Response.json({ok:testes.every(x=>x.passou),total:12,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Confere upload e aprovação manual após uso real da interface. Limpa somente dados e arquivo fictícios próprios; não registra pagamentos, movimenta estoque ou envia WhatsApp."});
 }catch(e){if(tx)await client.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,300)},{status:500});}finally{client.release();}
}
