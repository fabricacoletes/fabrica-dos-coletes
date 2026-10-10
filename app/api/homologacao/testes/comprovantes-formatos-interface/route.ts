import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {readFile,unlink,stat} from "fs/promises";
import {createHash} from "crypto";
import path from "path";
export const runtime="nodejs";export const dynamic="force-dynamic";
const hashes={jpg:"0551ecc36fd6406992af41fe0b55603f252c619b6973071a3617a227cb9ae737",pdf:"86ba8c5e6e7a0808bc70b6df29a8381e54e3df046737b920afe31d450cfee34e"};
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const {acao}=await request.json().catch(()=>({}));if(!["preparar","checkpoint","verificar"].includes(acao))return Response.json({ok:false,erro:"Ação inválida"},{status:400});
 const tag="HOMOLOG_UI47:"+session.userId,client=await db.connect();let tx=false;
 try{
  await client.query("BEGIN");tx=true;await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[tag]);
  const f=(await client.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;if(!off)throw Error("Automações devem permanecer desligadas");
  let rows=(await client.query("SELECT * FROM processos WHERE origem=$1 AND vendedor_id=$2 FOR UPDATE",[tag,session.userId])).rows;
  if(rows.length>1)throw Error("Mais de uma fixture encontrada");
  if(acao==="preparar"){
   if(!rows.length){
    const product=(await client.query("SELECT id FROM produtos WHERE codigo='TEST-9001'")).rows[0];if(!product)throw Error("Produto fictício ausente");
    const c=(await client.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('CLIENTE FICTICIO UI47','TESTE UI47',true) RETURNING id")).rows[0];
    const p=(await client.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,status_financeiro,valor_entrada_acordado,forma_pagamento,ativo) VALUES($1,$2,'TESTE UI47',$3,$3,'VENDA','LAYOUT_APROVACAO',1200,0,'PENDENTE',360,'PIX',true) RETURNING *",[c.id,session.userId,tag])).rows[0];rows=[p];
    await client.query("INSERT INTO processo_itens(processo_id,produto_id,descricao,quantidade,valor_unitario,subtotal) VALUES($1,$2,'CAMISA FICTICIA UI47',20,60,1200)",[p.id,product.id]);
    await client.query("INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos) VALUES($1,'HOMOLOG_UI47','Fixture JPG e PDF pela interface',$2,$3)",[p.id,session.userId,{numeroOriginal:p.numero}]);
   }
   await client.query("COMMIT");tx=false;return Response.json({ok:true,numero:rows[0].numero,limite:"Em TESTE UI47 registre manualmente Pix 360 com comprovante-ficticio-ui47.jpg e observação HOMOLOG_UI47_JPG. Abra JPG e confira checkpoint. Depois Cartão 3x com comprovante-ficticio-ui47.pdf e observação HOMOLOG_UI47_PDF. Abra PDF, reabra a venda e volte para verificar/limpar."});
  }
  if(rows.length!==1)throw Error("Prepare primeiro a venda fictícia");const row=rows[0];
  const h=(await client.query("SELECT * FROM processo_historico WHERE processo_id=$1",[row.id])).rows;
  const payments=(await client.query("SELECT * FROM pagamentos WHERE processo_id=$1",[row.id])).rows;
  const events=Number((await client.query("SELECT count(*) n FROM eventos_calendario WHERE processo_id=$1",[row.id])).rows[0].n),attachments=Number((await client.query("SELECT count(*) n FROM processo_anexos WHERE processo_id=$1",[row.id])).rows[0].n);
  const jpg=payments.find(p=>p.observacao==="HOMOLOG_UI47_JPG"),pdf=payments.find(p=>p.observacao==="HOMOLOG_UI47_PDF");
  const dir=path.resolve(process.env.UPLOAD_DIR||"/data/uploads","comprovantes",row.id);
  const inspect=async(p:any,ext:"jpg"|"pdf")=>{
   if(!p||p.comprovante_nome!==`comprovante-ficticio-ui47.${ext}`||p.registrado_por!==session.userId)throw Error("Metadados inesperados; fixture preservada");
   const file=path.resolve(p.comprovante_path||"");if(path.dirname(file)!==dir||!new RegExp(`^[-0-9a-f]{36}\\.${ext}$`,"i").test(path.basename(file)))throw Error("Caminho inesperado");
   return {file,hash:createHash("sha256").update(await readFile(file)).digest("hex")};
  };
  const j=await inspect(jpg,"jpg");
  const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
  if(acao==="checkpoint"){
   add("Pix manual JPG registra apenas R$ 360",payments.length===1&&jpg.forma==="PIX"&&Number(jpg.valor)===360&&jpg.parcelas===null);
   add("JPG fictício íntegro com operador correto",j.hash===hashes.jpg&&jpg.registrado_por===session.userId);
   add("Entrada 30% mantém PARCIAL e saldo R$ 840",Number(row.valor_total)===1200&&Number(row.valor_pago)===360&&row.status_financeiro==="PARCIAL"&&Number(row.valor_entrada_acordado)===360);
   add("Pagamento não inicia produção ou aprova layout",row.fase==="VENDA"&&row.status==="LAYOUT_APROVACAO"&&row.data_aprovacao_layout===null&&row.data_inicio_producao===null&&row.data_prevista_entrega===null&&events===0);
   const ok=testes.every(t=>t.passou);if(ok&&!h.some(x=>x.tipo_evento==="HOMOLOG_JPG_UI47"))await client.query("INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos) VALUES($1,'HOMOLOG_JPG_UI47','Checkpoint após JPG e Pix manual',$2,$3)",[row.id,session.userId,{pagamentoId:jpg.id,criadoEm:new Date(jpg.criado_em).toISOString(),hash:j.hash}]);
   await client.query("COMMIT");tx=false;return Response.json({ok,total:4,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Agora registre manualmente Cartão 3x com PDF fictício, abra o arquivo e reabra a venda antes de verificar/limpar."});
  }
  const d=await inspect(pdf,"pdf"),cp=h.find(x=>x.tipo_evento==="HOMOLOG_JPG_UI47"),original=h.find(x=>x.tipo_evento==="HOMOLOG_UI47");
  add("Checkpoint confirma Pix parcial com JPG",cp?.usuario_id===session.userId&&cp?.dados_novos?.hash===hashes.jpg);
  add("Exatamente dois lançamentos manuais sem duplicação",payments.length===2&&jpg.id!==pdf.id);
  add("Pix de R$ 360 preservado sem parcelas",jpg.forma==="PIX"&&Number(jpg.valor)===360&&jpg.parcelas===null);
  add("Cartão quita apenas saldo de R$ 840",pdf.forma==="CARTAO"&&Number(pdf.valor)===840);
  add("Cartão registra exatamente três parcelas",Number(pdf.parcelas)===3&&Number(row.parcelas_cartao)===3);
  add("JPG fictício íntegro após segundo pagamento",j.hash===hashes.jpg);
  add("PDF fictício íntegro após reabertura",d.hash===hashes.pdf);
  add("Comprovantes distintos ligados ao mesmo pedido",jpg.processo_id===row.id&&pdf.processo_id===row.id&&j.file!==d.file);
  add("Operador dos dois lançamentos preservado",jpg.registrado_por===session.userId&&pdf.registrado_por===session.userId);
  add("Pagamento Pix e data preservados",cp?.dados_novos?.pagamentoId===jpg.id&&cp?.dados_novos?.criadoEm===new Date(jpg.criado_em).toISOString());
  add("Total R$ 1200 quitado sem saldo",Number(row.valor_total)===1200&&Number(row.valor_pago)===1200&&row.status_financeiro==="PAGO");
  add("Entrada negociada de 30% preservada",Number(row.valor_entrada_acordado)===360);
  add("Numeração original preservada",String(row.numero)===String(original?.dados_novos?.numeroOriginal));
  add("Quitação não aprova layout nem muda fase",row.fase==="VENDA"&&row.status==="LAYOUT_APROVACAO"&&row.data_aprovacao_layout===null);
  add("Produção, entrega e calendário não iniciados",row.data_inicio_producao===null&&row.data_prevista_entrega===null&&events===0);
  add("Sem anexos genéricos ou histórico WhatsApp",attachments===0&&h.every(x=>["HOMOLOG_UI47","HOMOLOG_JPG_UI47"].includes(x.tipo_evento)&&x.usuario_id===session.userId));
  add("Chave Geral, IA e follow-ups desligados",off);
  if(!testes.every(t=>t.passou)){await client.query("ROLLBACK");tx=false;return Response.json({ok:false,total:19,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Fixture preservada; nenhuma limpeza executada."});}
  const c=(await client.query("SELECT nome FROM clientes WHERE id=$1",[row.cliente_id])).rows[0];if(!c||!["cliente ficticio ui47","cliente ficticio ui"].includes(c.nome.toLowerCase()))throw Error("Cliente inesperado; limpeza bloqueada");
  for(const file of [j.file,d.file])await unlink(file);
  let removed=true;for(const file of [j.file,d.file]){try{await stat(file);removed=false;}catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}}
  add("JPG e PDF fictícios removidos do armazenamento",removed);
  await client.query("DELETE FROM pagamentos WHERE processo_id=$1 AND id=ANY($2::uuid[])",[row.id,[jpg.id,pdf.id]]);await client.query("DELETE FROM processo_historico WHERE processo_id=$1",[row.id]);await client.query("DELETE FROM processo_itens WHERE processo_id=$1",[row.id]);await client.query("DELETE FROM processos WHERE id=$1 AND origem=$2 AND vendedor_id=$3",[row.id,tag,session.userId]);
  await client.query("DELETE FROM clientes WHERE id=$1 AND lower(nome) IN ('cliente ficticio ui47','cliente ficticio ui') AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[row.cliente_id]);
  add("Fixture, pagamentos, itens e histórico removidos",Number((await client.query("SELECT (SELECT count(*) FROM processos WHERE id=$1)+(SELECT count(*) FROM clientes WHERE id=$2)+(SELECT count(*) FROM pagamentos WHERE processo_id=$1)+(SELECT count(*) FROM processo_itens WHERE processo_id=$1)+(SELECT count(*) FROM processo_historico WHERE processo_id=$1) n",[row.id,row.cliente_id])).rows[0].n)===0);
  await client.query("COMMIT");tx=false;return Response.json({ok:testes.every(t=>t.passou),total:19,aprovados:testes.filter(t=>t.passou).length,testes,limite:"JPG/PDF e cartão 3x lançados manualmente em fixture fictícia pela interface. Não confirma banco, inicia produção, libera entrega ou envia mensagens. Limpeza restrita a arquivos de hash conhecido e dados próprios."});
 }catch(e){if(tx)await client.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,300)},{status:500});}finally{client.release();}
}
