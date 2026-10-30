import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(request:Request){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const {acao}=await request.json().catch(()=>({}));if(!["preparar","parcial","producao","verificar"].includes(acao))return Response.json({ok:false,erro:"Ação inválida"},{status:400});
 const tag="HOMOLOG_UI41:"+session.userId;const client=await db.connect();let tx=false;
 try{
  await client.query("BEGIN");tx=true;await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[tag]);
  const flags=(await client.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=flags?.automacao_ativa===false&&flags?.fluxo_ia_ativo===false&&flags?.followups_ativos===false;if(!off)throw Error("Automações devem permanecer desligadas");
  // Estruturas de teste ausentes no bootstrap; somente DDL no ambiente isolado.
  await client.query(`CREATE TABLE IF NOT EXISTS processo_historico(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),processo_id uuid NOT NULL REFERENCES processos(id) ON DELETE CASCADE,tipo_evento text NOT NULL,descricao text,usuario_id uuid REFERENCES vendedores(id),dados_anteriores jsonb,dados_novos jsonb,criado_em timestamptz NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS pagamentos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),processo_id uuid NOT NULL REFERENCES processos(id),forma text NOT NULL,valor numeric(12,2) NOT NULL,parcelas integer,comprovante_nome text,comprovante_path text,observacao text,registrado_por uuid REFERENCES vendedores(id),criado_em timestamptz NOT NULL DEFAULT now());`);
  await client.query(`CREATE TABLE IF NOT EXISTS eventos_calendario(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),titulo text,tipo text,data_inicio timestamptz,data_fim timestamptz,descricao text,cliente_id uuid,processo_id uuid,origem text,concluido boolean,ativo boolean,criado_em timestamptz DEFAULT now(),atualizado_em timestamptz DEFAULT now());`);
  await client.query(`CREATE TABLE IF NOT EXISTS estoque(produto_id uuid PRIMARY KEY REFERENCES produtos(id),quantidade_atual numeric NOT NULL,atualizado_em timestamptz);
  CREATE TABLE IF NOT EXISTS movimentacoes_estoque(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),produto_id uuid NOT NULL REFERENCES produtos(id),tipo text NOT NULL,quantidade numeric NOT NULL,fornecedor_id uuid,valor numeric,usuario_id uuid,observacao text,criado_em timestamptz DEFAULT now());`);
  const codigo="TEST-UI41-"+session.userId;
  let p=(await client.query("SELECT * FROM processos WHERE origem=$1 AND vendedor_id=$2 FOR UPDATE",[tag,session.userId])).rows;
  if(p.length>1)throw Error("Mais de uma fixture encontrada");
  if(acao==="preparar"){
   if(!p.length){
    const existente=(await client.query("SELECT id FROM produtos WHERE codigo=$1",[codigo])).rows[0];if(existente)throw Error("Produto de fixture órfão; investigar antes de preparar");
    const produto=(await client.query("INSERT INTO produtos(codigo,nome,preco,tamanho,unidade,ativo) VALUES($1,'CAMISA FICTICIA UI41',60,'P AO GG','UND',true) RETURNING id",[codigo])).rows[0];
    await client.query("INSERT INTO estoque(produto_id,quantidade_atual) VALUES($1,50)",[produto.id]);
    const c=(await client.query("INSERT INTO clientes(nome,equipe_empresa,ativo) VALUES('CLIENTE FICTICIO UI41','TESTE UI41',true) RETURNING id")).rows[0];
    const novo=(await client.query("INSERT INTO processos(cliente_id,vendedor_id,equipe_empresa,origem,observacoes,fase,status,valor_total,valor_pago,valor_entrada_acordado,forma_pagamento,prazo_dias_uteis,ativo) VALUES($1,$2,'TESTE UI41',$3,$3,'VENDA','LAYOUT_APROVACAO',1200,0,720,'PIX',8,true) RETURNING *",[c.id,session.userId,tag])).rows[0];p=[novo];
    await client.query("INSERT INTO processo_itens(processo_id,produto_id,descricao,quantidade,valor_unitario,subtotal) VALUES($1,$2,'CAMISA FICTICIA UI41',20,60,1200)",[novo.id,produto.id]);
    await client.query("INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos) VALUES($1,'HOMOLOG_UI41','Fixture fictícia para teste de interface',$2,$3)",[novo.id,session.userId,{numeroOriginal:novo.numero,produtoId:produto.id}]);
   }
   if(Number(p[0].valor_entrada_acordado)!==720)throw Error("Fixture anterior com entrada inferior a 60%; preservar e investigar antes de repetir");
   await client.query("COMMIT");tx=false;return Response.json({ok:true,preparado:true,id:p[0].id,numero:p[0].numero,limite:"TESTE UI41: registre PIX fictício 720 com observação HOMOLOG_UI41_ENTRADA, confira PARCIAL neste painel, aprove o layout e avance para Prensa, confira produção, siga Costura e Material em Loja, registre complemento fictício 480 com observação HOMOLOG_UI41_QUITACAO, finalize Entregue e verifique/limpe. Apenas a fixture própria será removida."});
  }
  if(!p.length)throw Error("Prepare primeiro o orçamento fictício");const row=p[0];
  const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
  const h=(await client.query("SELECT tipo_evento,dados_novos FROM processo_historico WHERE processo_id=$1",[row.id])).rows;
  const pg=(await client.query("SELECT * FROM pagamentos WHERE processo_id=$1 ORDER BY criado_em",[row.id])).rows;const pagos=pg.length;
  const itens=(await client.query("SELECT * FROM processo_itens WHERE processo_id=$1",[row.id])).rows;
  const eventos=Number((await client.query("SELECT count(*) n FROM eventos_calendario WHERE processo_id=$1",[row.id])).rows[0].n);
  const meta=h.find(x=>x.tipo_evento==="HOMOLOG_UI41")?.dados_novos;
  const produtoId=meta?.produtoId;if(!produtoId)throw Error("Fixture sem identificação de produto próprio");
  const produto=(await client.query("SELECT id FROM produtos WHERE id=$1 AND codigo=$2",[produtoId,codigo])).rows[0];if(!produto)throw Error("Produto não pertence à fixture");
  if(itens.some(x=>x.produto_id!==produtoId)||pg.some(x=>!['HOMOLOG_UI41_ENTRADA','HOMOLOG_UI41_QUITACAO'].includes(x.observacao)||x.forma!=="PIX"||x.comprovante_path))throw Error("Fixture com dados inesperados; preservada para investigação");
  const estoque=Number((await client.query("SELECT quantidade_atual FROM estoque WHERE produto_id=$1",[produtoId])).rows[0]?.quantidade_atual);
  const movimentos=(await client.query("SELECT * FROM movimentacoes_estoque WHERE produto_id=$1",[produtoId])).rows;
  if(acao==="parcial"||acao==="producao"){
   const parcial=Number(row.valor_pago)===720&&row.status_financeiro==="PARCIAL"&&pagos===1&&Number(pg[0].valor)===720&&Number(row.valor_entrada_acordado)===720;
   add("Entrada fictícia registrada manualmente: 60% e PARCIAL",parcial);
   if(acao==="parcial"){
    add("Pagamento sozinho não inicia produção",row.status==="LAYOUT_APROVACAO"&&row.data_inicio_producao===null&&eventos===0);
    add("Estoque permanece em 50 sem movimentos",estoque===50&&movimentos.length===0);
   }else{
    add("Prensa iniciada com entrada negociada de 60%",row.status==="PRENSA"&&Boolean(row.data_aprovacao_layout)&&Boolean(row.data_inicio_producao)&&Boolean(row.data_prevista_entrega));
    add("Baixa única de 20 peças: estoque 30",estoque===30&&movimentos.length===1&&Number(movimentos[0].quantidade)===20);
    add("Um evento de entrega e um início no histórico",eventos===1&&h.filter(x=>x.tipo_evento==="INICIO_PRODUCAO").length===1);
   }
   const ok=testes.every(x=>x.passou);
   if(ok&&!h.some(x=>x.tipo_evento==="HOMOLOG_CHECK_"+acao.toUpperCase()))await client.query("INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos) VALUES($1,$2,'Checkpoint fictício de homologação',$3,$4)",[row.id,"HOMOLOG_CHECK_"+acao.toUpperCase(),session.userId,{status:row.status,valorPago:Number(row.valor_pago),estoque}]);
   await client.query("COMMIT");tx=false;return Response.json({ok,total:testes.length,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Checkpoint da fixture, sem limpar. Não grava pagamentos nem modifica o status do pedido. Continue os cliques no formulário real."});
  }
  add("Checkpoint: pagamento de 60% não iniciou produção sozinho",h.some(x=>x.tipo_evento==="HOMOLOG_CHECK_PARCIAL"));
  add("Checkpoint: produção iniciou com entrada negociada de 60%",h.some(x=>x.tipo_evento==="HOMOLOG_CHECK_PRODUCAO"));
  add("Pedido chega a ENTREGUE pela interface",row.fase==="VENDA"&&row.status==="ENTREGUE");
  add("Numeração preservada durante todo o ciclo",String(row.numero)===String(meta.numeroOriginal));
  add("Dois pagamentos fictícios manuais: R$ 720 e R$ 480",pagos===2&&Number(pg[0].valor)===720&&Number(pg[1].valor)===480);
  add("Quitação de R$ 1.200 e status PAGO",Number(row.valor_pago)===1200&&Number(row.valor_total)===1200&&row.status_financeiro==="PAGO");
  add("Baixa de estoque única, mesmo após demais status",estoque===30&&movimentos.length===1&&movimentos[0].tipo==="SAIDA_AUTOMATICA"&&Number(movimentos[0].quantidade)===20);
  add("Um único início com datas de produção e entrega",h.filter(x=>x.tipo_evento==="INICIO_PRODUCAO").length===1&&Boolean(row.data_inicio_producao)&&Boolean(row.data_prevista_entrega));
  const statuses=h.filter(x=>x.tipo_evento==="STATUS").map(x=>x.dados_novos?.status);
  add("Histórico de Prensa, Costura, Material em Loja e Entregue",statuses.length===4&&['PRENSA','COSTURA','MATERIAL_EM_LOJA','ENTREGUE'].every(x=>statuses.includes(x)));
  const calendario=(await client.query("SELECT titulo FROM eventos_calendario WHERE processo_id=$1",[row.id])).rows;
  add("Evento único de entrega usa o nome da equipe",calendario.length===1&&calendario[0].titulo===row.equipe_empresa);
  add("Automações desligadas e nenhum aviso WhatsApp no histórico",off&&!h.some(x=>x.tipo_evento==="WHATSAPP"));
  if(!testes.every(x=>x.passou)){
   await client.query("ROLLBACK");tx=false;return Response.json({ok:false,total:12,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Fixture preservada para investigar falhas e concluir o ciclo; não houve limpeza."});
  }
  await client.query("DELETE FROM pagamentos WHERE processo_id=$1",[row.id]);
  await client.query("DELETE FROM eventos_calendario WHERE processo_id=$1",[row.id]);
  await client.query("DELETE FROM processo_historico WHERE processo_id=$1",[row.id]);
  await client.query("DELETE FROM processo_itens WHERE processo_id=$1",[row.id]);
  await client.query("DELETE FROM processos WHERE id=$1 AND origem=$2",[row.id,tag]);
  await client.query("DELETE FROM clientes WHERE id=$1 AND lower(nome) LIKE 'cliente ficticio ui%' AND NOT EXISTS(SELECT 1 FROM processos WHERE cliente_id=$1)",[row.cliente_id]);
  await client.query("DELETE FROM movimentacoes_estoque WHERE produto_id=$1",[produtoId]);
  await client.query("DELETE FROM estoque WHERE produto_id=$1",[produtoId]);
  await client.query("DELETE FROM produtos WHERE id=$1 AND codigo=$2",[produtoId,codigo]);
  add("Fixture, pagamentos, estoque, calendário e cliente removidos",Number((await client.query("SELECT (SELECT count(*) FROM processos WHERE id=$1)+(SELECT count(*) FROM clientes WHERE id=$2)+(SELECT count(*) FROM produtos WHERE id=$3)+(SELECT count(*) FROM pagamentos WHERE processo_id=$1)+(SELECT count(*) FROM eventos_calendario WHERE processo_id=$1)+(SELECT count(*) FROM estoque WHERE produto_id=$3)+(SELECT count(*) FROM movimentacoes_estoque WHERE produto_id=$3) n",[row.id,row.cliente_id,produtoId])).rows[0].n)===0);
  await client.query("COMMIT");tx=false;
  return Response.json({ok:testes.length===12&&testes.every(x=>x.passou),total:12,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Valida checkpoints e estado final após cliques reais. Remove exclusivamente pedido, cliente, produto, pagamentos e estoque fictícios identificados por origem e operador. Não envia mensagens nem usa dados ou pagamentos reais."});
 }catch(e){if(tx){await client.query("ROLLBACK");tx=false}return Response.json({ok:false,erro:String(e).slice(0,300)},{status:500})}
 finally{client.release()}
}
