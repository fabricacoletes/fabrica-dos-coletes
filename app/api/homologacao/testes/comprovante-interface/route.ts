import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {readFile,unlink,stat} from "fs/promises";
import {createHash} from "crypto";
import path from "path";
export const runtime="nodejs";export const dynamic="force-dynamic";
const expectedHash="c754645b0143899a46e9b4232ece70687a4c66311bedde15dbebae4008a323d9";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const {acao}=await request.json().catch(()=>({}));if(!["preparar","rejeicao","checkpoint","verificar"].includes(acao))return Response.json({ok:false,erro:"Ação inválida"},{status:400});
 const tag="HOMOLOG_UI46:"+session.userId;const client=await db.connect();let tx=false;
 try{
  await client.query("BEGIN");tx=true;await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[tag]);
  const f=(await client.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;if(!off)throw Error("Automações devem permanecer desligadas");
  let rows=(await client.query("SELECT * FROM processos WHERE origem=$1 AND vendedor_id=$2 FOR UPDATE",[tag,session.userId])).rows;
  if(rows.length>1)throw Error("Mais de uma fixture encontrada");
  if(acao==="preparar"){
   if(!rows.length){
    const product=(await client.query("SELECT id FROM produtos WHERE codigo='TEST-9001'")).rows[0];if(!product)throw Error("Produto fictício ausente");
    const c=(await client.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('CLIENTE FICTICIO UI46','TESTE UI46',true) RETURNING id")).rows[0];
    const p=(await client.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,status_financeiro,valor_entrada_acordado,forma_pagamento,ativo) VALUES($1,$2,'TESTE UI46',$3,$3,'VENDA','LAYOUT_APROVACAO',1200,0,'PENDENTE',360,'PIX',true) RETURNING *",[c.id,session.userId,tag])).rows[0];rows=[p];
    await client.query("INSERT INTO processo_itens(processo_id,produto_id,descricao,quantidade,valor_unitario,subtotal) VALUES($1,$2,'CAMISA FICTICIA UI46',20,60,1200)",[p.id,product.id]);
    await client.query("INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos) VALUES($1,'HOMOLOG_UI46','Fixture de comprovante pela interface',$2,$3)",[p.id,session.userId,{numeroOriginal:p.numero}]);
   }
   await client.query("COMMIT");tx=false;return Response.json({ok:true,numero:rows[0].numero,limite:"Abra a venda fictícia em Vendas → Pagamentos. Primeiro tente R$ 360 com nao-permitido-ui46.txt e confira a rejeição. Confira rejeição no painel. Depois registre R$ 360 com comprovante-ficticio-ui46.png e observação HOMOLOG_UI46_PAGAMENTO. Abra o PNG e confira checkpoint antes do redeploy; reabra depois e volte para verificar/limpar."});
  }
  if(rows.length!==1)throw Error("Prepare primeiro a venda fictícia");const row=rows[0];
  const h=(await client.query("SELECT * FROM processo_historico WHERE processo_id=$1",[row.id])).rows;
  const payments=(await client.query("SELECT * FROM pagamentos WHERE processo_id=$1",[row.id])).rows;
  const events=Number((await client.query("SELECT count(*) n FROM eventos_calendario WHERE processo_id=$1",[row.id])).rows[0].n);
  const attachments=Number((await client.query("SELECT count(*) n FROM processo_anexos WHERE processo_id=$1",[row.id])).rows[0].n);
  const dir=path.resolve(process.env.UPLOAD_DIR||"/data/uploads","comprovantes",row.id);
  const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
  if(acao==="rejeicao"){
   let absent=false;try{await stat(dir);}catch(e){absent=(e as NodeJS.ErrnoException).code==="ENOENT";}
   add("Rejeição não registrou pagamento nem alterou saldo",payments.length===0&&Number(row.valor_pago)===0&&row.status_financeiro==="PENDENTE"&&Number(row.valor_total)===1200);
   add("Arquivo inválido não criou diretório, anexo ou produção",absent&&attachments===0&&events===0&&row.data_inicio_producao===null&&row.data_aprovacao_layout===null);
   const ok=testes.every(t=>t.passou);if(ok&&!h.some(x=>x.tipo_evento==="HOMOLOG_REJEICAO_UI46"))await client.query("INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos) VALUES($1,'HOMOLOG_REJEICAO_UI46','Checkpoint após rejeição pela interface',$2,$3)",[row.id,session.userId,{valorPago:0,semArquivo:true}]);
   await client.query("COMMIT");tx=false;return Response.json({ok,total:2,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Checkpoint de persistência após rejeição observada na interface. Não lança pagamentos nem remove a fixture."});
  }
  const p=payments[0];const metadata=payments.length===1&&p.forma==="PIX"&&Number(p.valor)===360&&p.comprovante_nome==="comprovante-ficticio-ui46.png"&&p.observacao==="HOMOLOG_UI46_PAGAMENTO"&&p.registrado_por===session.userId;
  const file=p?path.resolve(p.comprovante_path||""):"";
  if(!metadata||path.dirname(file)!==dir||!/^[-0-9a-f]{36}\.png$/i.test(path.basename(file)))throw Error("Comprovante ausente ou inesperado; fixture preservada");
  const hash=createHash("sha256").update(await readFile(file)).digest("hex");
  const deploymentId=process.env.RAILWAY_DEPLOYMENT_ID;if(!deploymentId)throw Error("Identificação do deployment indisponível");
  if(acao==="checkpoint"){
   add("Pagamento manual tem valor, arquivo e operador corretos",metadata);
   add("PNG fictício está íntegro antes do redeploy",hash===expectedHash);
   add("Saldo é R$ 840 e pagamento é PARCIAL",Number(row.valor_pago)===360&&Number(row.valor_total)===1200&&row.status_financeiro==="PARCIAL");
   add("Entrada de 30% não inicia produção ou aprova layout",Number(row.valor_entrada_acordado)===360&&row.data_inicio_producao===null&&row.data_aprovacao_layout===null&&row.data_prevista_entrega===null&&events===0);
   const ok=testes.every(t=>t.passou);if(ok&&!h.some(x=>x.tipo_evento==="HOMOLOG_PAGO_UI46"))await client.query("INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos) VALUES($1,'HOMOLOG_PAGO_UI46','Checkpoint antes do redeploy',$2,$3)",[row.id,session.userId,{pagamentoId:p.id,criadoEm:new Date(p.criado_em).toISOString(),hash,deploymentId}]);
   await client.query("COMMIT");tx=false;return Response.json({ok,total:4,aprovados:testes.filter(t=>t.passou).length,testes,deploymentId,limite:"Checkpoint sem limpeza. Agora faça redeploy do mesmo serviço isolado, aguarde SUCCESS e saúde; reabra a venda e o comprovante antes de verificar/limpar."});
  }
  const checkpoint=h.find(x=>x.tipo_evento==="HOMOLOG_PAGO_UI46");const original=h.find(x=>x.tipo_evento==="HOMOLOG_UI46");
  add("Rejeição pela interface preservou saldo zero e ausência de arquivo",h.some(x=>x.tipo_evento==="HOMOLOG_REJEICAO_UI46"&&x.usuario_id===session.userId&&x.dados_novos?.valorPago===0&&x.dados_novos?.semArquivo===true));
  add("Checkpoint anterior registrou pagamento e hash",checkpoint?.usuario_id===session.userId&&checkpoint?.dados_novos?.hash===expectedHash);
  add("Verificação ocorre em deployment diferente do checkpoint",Boolean(checkpoint?.dados_novos?.deploymentId)&&checkpoint?.dados_novos?.deploymentId!==deploymentId);
  add("Um pagamento mantém metadados do comprovante",metadata);
  add("PNG fictício permanece íntegro após redeploy",hash===expectedHash);
  add("Numeração original da venda preservada",String(row.numero)===String(original?.dados_novos?.numeroOriginal));
  add("Valor parcial e saldo de R$ 840 preservados",Number(row.valor_pago)===360&&Number(row.valor_total)===1200&&row.status_financeiro==="PARCIAL");
  add("Entrada negociada de 30% permanece R$ 360",Number(row.valor_entrada_acordado)===360);
  add("Operador do lançamento manual preservado",p.registrado_por===session.userId);
  add("Mesmo pagamento e data após redeploy sem duplicação",checkpoint?.dados_novos?.pagamentoId===p.id&&checkpoint?.dados_novos?.criadoEm===new Date(p.criado_em).toISOString()&&payments.length===1);
  add("Comprovante não aprova layout nem converte fase",row.data_aprovacao_layout===null&&row.fase==="VENDA"&&row.status==="LAYOUT_APROVACAO");
  add("Produção e prazo não iniciados automaticamente",row.data_inicio_producao===null&&row.data_prevista_entrega===null);
  add("Nenhum evento de calendário ou anexo genérico criado",events===0&&attachments===0);
  add("Automações desligadas sem histórico WhatsApp",off&&h.every(x=>["HOMOLOG_UI46","HOMOLOG_REJEICAO_UI46","HOMOLOG_PAGO_UI46"].includes(x.tipo_evento)&&x.usuario_id===session.userId));
  if(!testes.every(t=>t.passou)){await client.query("ROLLBACK");tx=false;return Response.json({ok:false,total:16,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Fixture preservada para investigar; nenhuma limpeza executada."});}
  await unlink(file);let absent=false;try{await stat(file);}catch(e){absent=(e as NodeJS.ErrnoException).code==="ENOENT";}add("Comprovante fictício removido do armazenamento",absent);
  await client.query("DELETE FROM pagamentos WHERE id=$1 AND processo_id=$2",[p.id,row.id]);await client.query("DELETE FROM processo_historico WHERE processo_id=$1",[row.id]);await client.query("DELETE FROM processo_itens WHERE processo_id=$1",[row.id]);await client.query("DELETE FROM processos WHERE id=$1 AND origem=$2 AND vendedor_id=$3",[row.id,tag,session.userId]);
  await client.query("DELETE FROM clientes WHERE id=$1 AND lower(nome) IN ('cliente ficticio ui46','cliente ficticio ui') AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[row.cliente_id]);
  add("Venda, cliente, pagamento, itens e histórico fictícios removidos",Number((await client.query("SELECT (SELECT count(*) FROM processos WHERE id=$1)+(SELECT count(*) FROM clientes WHERE id=$2)+(SELECT count(*) FROM pagamentos WHERE processo_id=$1)+(SELECT count(*) FROM processo_itens WHERE processo_id=$1)+(SELECT count(*) FROM processo_historico WHERE processo_id=$1) n",[row.id,row.cliente_id])).rows[0].n)===0);
  await client.query("COMMIT");tx=false;return Response.json({ok:testes.every(t=>t.passou),total:16,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Confere rejeição e pagamento fictício feitos pela interface e persistência após troca real de deployment. Limpeza restrita à fixture e arquivo de hash conhecido. Não confirma recebimento bancário nem inicia produção ou envia mensagens."});
 }catch(e){if(tx)await client.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,300)},{status:500});}finally{client.release();}
}
