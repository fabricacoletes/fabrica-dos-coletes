import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const {acao}=await request.json().catch(()=>({}));if(!["preparar","checkpoint","verificar"].includes(acao))return Response.json({ok:false,erro:"Ação inválida"},{status:400});
 const tag="HOMOLOG_UI49:"+session.userId,client=await db.connect();let tx=false;
 try{
  await client.query("BEGIN");tx=true;await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[tag]);
  const f=(await client.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;if(!off)throw Error("Automações devem permanecer desligadas");
  let rows=(await client.query("SELECT * FROM processos WHERE origem=$1 AND vendedor_id=$2 FOR UPDATE",[tag,session.userId])).rows;
  if(rows.length>1)throw Error("Mais de uma fixture encontrada");
  if(acao==="preparar"){
   if(!rows.length){
    const product=(await client.query("SELECT id FROM produtos WHERE codigo='TEST-9001'")).rows[0];if(!product)throw Error("Produto fictício ausente");
    const c=(await client.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('Cliente Ficticio UI49','Teste UI49',true) RETURNING id")).rows[0];
    const p=(await client.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,status_financeiro,valor_entrada_acordado,forma_pagamento,ativo) VALUES($1,$2,'Teste UI49',$3,$3,'VENDA','LAYOUT_APROVACAO',1200,0,'PENDENTE',360,'PIX',true) RETURNING *",[c.id,session.userId,tag])).rows[0];rows=[p];
    await client.query("INSERT INTO processo_itens(processo_id,produto_id,descricao,quantidade,valor_unitario,subtotal) VALUES($1,$2,'CAMISA FICTICIA UI49',20,60,1200)",[p.id,product.id]);
    await client.query("INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos) VALUES($1,'HOMOLOG_UI49','Fixture de carregamento de venda pela interface',$2,$3)",[p.id,session.userId,{numeroOriginal:p.numero}]);
   }
   await client.query("COMMIT");tx=false;return Response.json({ok:true,numero:rows[0].numero,limite:"Em Vendas abra Teste UI49. Durante Carregando não deve haver formulário ou Salvar. Aguarde os dados e confira checkpoint. Altere apenas observações para HOMOLOG_UI49_EDITADA e salve. Verifique/limpe. Sem recarregar a lista de Vendas, feche e abra novamente a linha removida: deve mostrar Venda não encontrada e apenas Tentar novamente, sem formulário."});
  }
  if(rows.length!==1)throw Error("Prepare primeiro a venda fictícia");const row=rows[0];
  const c=(await client.query("SELECT * FROM clientes WHERE id=$1",[row.cliente_id])).rows[0];
  const h=(await client.query("SELECT * FROM processo_historico WHERE processo_id=$1",[row.id])).rows,original=h.find(x=>x.tipo_evento==="HOMOLOG_UI49");
  const itens=(await client.query("SELECT * FROM processo_itens WHERE processo_id=$1",[row.id])).rows;
  const payments=Number((await client.query("SELECT count(*) n FROM pagamentos WHERE processo_id=$1",[row.id])).rows[0].n);
  const extra=Number((await client.query("SELECT (SELECT count(*) FROM eventos_calendario WHERE processo_id=$1)+(SELECT count(*) FROM processo_anexos WHERE processo_id=$1) n",[row.id])).rows[0].n);
  const intact=itens.length===1&&Number(itens[0].quantidade)===20&&Number(itens[0].valor_unitario)===60&&Number(itens[0].subtotal)===1200;
  const financial=Number(row.valor_total)===1200&&Number(row.valor_pago)===0&&Number(row.valor_entrada_acordado)===360&&row.status_financeiro==="PENDENTE";
  const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
  if(acao==="checkpoint"){
   add("Itens originais completos sem salvamento prematuro",intact&&!h.some(x=>x.tipo_evento==="EDICAO"));
   add("Valores e entrada 30% intactos",financial);
   add("Observações originais não foram apagadas",row.observacoes===tag);
   add("Sem pagamentos, anexos ou produção",payments===0&&extra===0&&row.data_inicio_producao===null&&row.data_aprovacao_layout===null);
   const ok=testes.every(t=>t.passou);if(ok&&!h.some(x=>x.tipo_evento==="HOMOLOG_CARREGAMENTO_UI49"))await client.query("INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos) VALUES($1,'HOMOLOG_CARREGAMENTO_UI49','Checkpoint antes da edição manual',$2,$3)",[row.id,session.userId,{itensPreservados:true,semEdicao:true}]);
   await client.query("COMMIT");tx=false;return Response.json({ok,total:4,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Agora altere apenas observações para HOMOLOG_UI49_EDITADA e salve. Volte para verificar/limpar, depois abra a linha removida sem atualizar a listagem para conferir o estado de erro bloqueado."});
  }
  add("Checkpoint preservou itens antes da edição",h.some(x=>x.tipo_evento==="HOMOLOG_CARREGAMENTO_UI49"&&x.usuario_id===session.userId&&x.dados_novos?.itensPreservados===true&&x.dados_novos?.semEdicao===true));
  add("Numeração original preservada",String(row.numero)===String(original?.dados_novos?.numeroOriginal));
  add("Cliente fictício e equipe corretos",c?.nome==="Cliente Ficticio UI49"&&row.equipe_empresa==="Teste UI49");
  add("Item, quantidade, preço e subtotal preservados",intact);
  add("Edição manual altera apenas observação esperada",row.observacoes==="HOMOLOG_UI49_EDITADA");
  add("Total, entrada e financeiro preservados",financial);
  add("Nenhum pagamento criado",payments===0);
  add("Nenhum anexo ou evento criado",extra===0);
  add("Produção e layout não iniciados",row.fase==="VENDA"&&row.status==="LAYOUT_APROVACAO"&&row.data_inicio_producao===null&&row.data_aprovacao_layout===null&&row.data_prevista_entrega===null);
  add("Automações desligadas com histórico próprio",off&&h.every(x=>["HOMOLOG_UI49","HOMOLOG_CARREGAMENTO_UI49","EDICAO"].includes(x.tipo_evento)&&x.usuario_id===session.userId));
  add("Uma edição manual sem duplicação",h.filter(x=>x.tipo_evento==="EDICAO").length===1);
  if(!testes.every(t=>t.passou)){await client.query("ROLLBACK");tx=false;return Response.json({ok:false,total:12,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Fixture preservada para investigar; nenhuma limpeza."});}
  await client.query("DELETE FROM processo_historico WHERE processo_id=$1",[row.id]);await client.query("DELETE FROM processo_itens WHERE processo_id=$1",[row.id]);await client.query("DELETE FROM processos WHERE id=$1 AND origem=$2 AND vendedor_id=$3",[row.id,tag,session.userId]);
  await client.query("DELETE FROM clientes WHERE id=$1 AND nome='Cliente Ficticio UI49' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[row.cliente_id]);
  add("Cliente, venda, itens e histórico fictícios removidos",Number((await client.query("SELECT (SELECT count(*) FROM processos WHERE id=$1)+(SELECT count(*) FROM clientes WHERE id=$2)+(SELECT count(*) FROM processo_itens WHERE processo_id=$1)+(SELECT count(*) FROM processo_historico WHERE processo_id=$1) n",[row.id,row.cliente_id])).rows[0].n)===0);
  await client.query("COMMIT");tx=false;return Response.json({ok:testes.every(t=>t.passou),total:12,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Doze verificações de persistência e limpeza após leitura completa e edição manual fictícia. Agora abra a linha removida sem atualizar Vendas para conferir erro sem formulário. Não registra pagamentos nem envia mensagens."});
 }catch(e){if(tx)await client.query("ROLLBACK");return Response.json({ok:false,erro:String(e).slice(0,300)},{status:500});}finally{client.release();}
}
