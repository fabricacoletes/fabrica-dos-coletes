import { validarSaldoRegistrado } from "@/lib/payment-balance";
import { calcularDataPrevistaEntrega } from "@/lib/prazo";
import { podeEntrarProducao } from "@/lib/financeiro";
import {ensureProcessLifecycleSchema} from "@/lib/ensure-process-lifecycle-schema";
import { movimentarEstoque } from "@/lib/estoque";

const STATUS_PRODUCAO=new Set(["PRENSA","COSTURA","MATERIAL_EM_LOJA","ENTREGUE"]);

export async function iniciarProducaoProcesso(
  client:any,
  processoId:string,
  usuarioId?:string|null,
  options?:{
    ignorarFinanceiro?:boolean;
    prazoDiasOverride?:number;
    dataPrevistaOverride?:string|null;
    origem?:string;
  }
){
  await ensureProcessLifecycleSchema();
  const r=await client.query(`
    SELECT
      p.id,p.numero,p.status,p.valor_total,p.valor_pago,p.forma_pagamento,p.reposicao,p.valor_entrada_acordado,
      p.estoque_baixado_em,p.data_inicio_producao,p.data_prevista_entrega,p.data_aprovacao_layout,
      p.prazo_dias_uteis,p.cliente_id,p.equipe_empresa,c.nome AS cliente_nome
    FROM processos p
    LEFT JOIN clientes c ON c.id=p.cliente_id
    WHERE p.id=$1 AND p.ativo=true AND p.fase='VENDA'
    FOR UPDATE OF p
  `,[processoId]);
  if(!r.rowCount)throw new Error("Venda não encontrada.");

  const p=r.rows[0];
  if(p.status==="CANCELADA")throw new Error("Pedido cancelado não pode iniciar produção.");
  await validarSaldoRegistrado(client,p);
  const jaEmProducao=STATUS_PRODUCAO.has(String(p.status||"").toUpperCase());

  if(!jaEmProducao){
    if(!p.data_aprovacao_layout)throw new Error("Aprove o layout antes de iniciar a produção.");
    const liberado=podeEntrarProducao({
      formaPagamento:p.forma_pagamento,
      valorTotal:Number(p.valor_total??0),
      valorPago:Number(p.valor_pago??0),
      reposicao:Boolean(p.reposicao),
      valorEntradaAcordado:p.valor_entrada_acordado==null?null:Number(p.valor_entrada_acordado)
    });
    if(!liberado){
      if(Number(p.valor_total??0)<=0){
        throw new Error("Defina o valor total do pedido antes de colocá-lo em produção.");
      }
      throw new Error("Pagamento insuficiente para colocar o pedido em produção.");
    }

    if(!p.estoque_baixado_em){
      const itens=await client.query(`
        SELECT produto_id,SUM(quantidade)::numeric AS quantidade
        FROM processo_itens
        WHERE processo_id=$1 AND produto_id IS NOT NULL
        GROUP BY produto_id
      `,[processoId]);
      for(const item of itens.rows){
        await movimentarEstoque(client,{
          produtoId:item.produto_id,
          tipo:"SAIDA_AUTOMATICA",
          quantidade:Number(item.quantidade),
          usuarioId:usuarioId??null,
          observacao:`Saída automática ao liberar processo #${p.numero} para produção`
        });
      }
      await client.query("UPDATE processos SET estoque_baixado_em=now() WHERE id=$1",[processoId]);
    }

    await client.query("UPDATE processos SET status='PRENSA',atualizado_em=now() WHERE id=$1",[processoId]);
  }

  if(p.data_inicio_producao){
    return {
      ok:true,
      ja_iniciado:true,
      data_inicio_producao:p.data_inicio_producao,
      data_prevista_entrega:p.data_prevista_entrega
    };
  }

  // Reuse the active delivery event, including a manually adjusted one.
  // A new manual date submitted together with PRENSA takes precedence.
  const evento=await client.query(`
    SELECT id,origem
    FROM eventos_calendario
    WHERE processo_id=$1 AND origem IN ('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA') AND ativo=true
    ORDER BY CASE WHEN origem='ENTREGA_AJUSTADA' THEN 0 ELSE 1 END, criado_em DESC
    LIMIT 1
  `,[processoId]);

  const agora=new Date();
  const prazo=Number(options?.prazoDiasOverride??p.prazo_dias_uteis??8);
  // Explicit null clears a manually adjusted date; an omitted override preserves it.
  const temDataPrevistaOverride=options!=null&&Object.prototype.hasOwnProperty.call(options,"dataPrevistaOverride");
  // Before production, a delivery date saved on the sale may have no calendar event yet.
  // Preserve it as a manual date unless an explicit override (including null) was supplied.
  const dataAjustada=temDataPrevistaOverride
    ? options?.dataPrevistaOverride
    : (evento.rows[0]?.origem==="ENTREGA_AJUSTADA" || !evento.rowCount ? p.data_prevista_entrega : null);
  const entrega=dataAjustada||calcularDataPrevistaEntrega(agora,prazo);

  await client.query(`
    UPDATE processos
    SET data_inicio_producao=$1,
        data_prevista_entrega=$2,
        atualizado_em=now()
    WHERE id=$3
  `,[agora,entrega,processoId]);

  const equipeEmpresa=String(p.equipe_empresa||"").trim();
  const titulo=equipeEmpresa||`Pedido #${p.numero} - ${p.cliente_nome||"Cliente"}`;
  const descricao=dataAjustada
    ?`Entrega prevista do pedido #${p.numero}, com data ajustada manualmente.`
    :options?.origem==="APROVACAO_LAYOUT"
      ?`Entrega prevista do pedido #${p.numero}, calculada em ${prazo} dias úteis a partir da aprovação do layout.`
      :`Entrega prevista do pedido #${p.numero}, calculada em ${prazo} dias úteis a partir da entrada em produção.`;

  if(evento.rowCount){
    await client.query(`
      UPDATE eventos_calendario
      SET titulo=$1,tipo='ENTREGA',
          data_inicio=CASE WHEN origem='ENTREGA_AJUSTADA' AND NOT $6::boolean THEN data_inicio ELSE ($2::date + time '12:00') AT TIME ZONE 'America/Bahia' END,
          origem=CASE WHEN $7::boolean THEN 'ENTREGA_AUTOMATICA' WHEN $8::boolean THEN 'ENTREGA_AJUSTADA' ELSE origem END,
          data_fim=NULL,descricao=$3,
          cliente_id=$4,concluido=false,ativo=true,atualizado_em=now()
      WHERE id=$5
    `,[titulo,entrega,descricao,p.cliente_id??null,evento.rows[0].id,Boolean(temDataPrevistaOverride||!dataAjustada),Boolean(!dataAjustada&&evento.rows[0]?.origem==="ENTREGA_AJUSTADA"),Boolean(dataAjustada)]);
  }else{
    await client.query(`
      INSERT INTO eventos_calendario
        (titulo,tipo,data_inicio,data_fim,descricao,cliente_id,processo_id,origem,concluido,ativo)
      VALUES($1,'ENTREGA',($2::date + time '12:00') AT TIME ZONE 'America/Bahia',NULL,$3,$4,$5,CASE WHEN $6::boolean THEN 'ENTREGA_AJUSTADA' ELSE 'ENTREGA_AUTOMATICA' END,false,true)
    `,[titulo,entrega,descricao,p.cliente_id??null,processoId,Boolean(dataAjustada)]);
  }

  await client.query(`
    INSERT INTO processo_historico
      (processo_id,tipo_evento,descricao,usuario_id,dados_novos)
    VALUES($1,'INICIO_PRODUCAO',$2,$3,$4)
  `,[
    processoId,
    options?.origem==="APROVACAO_LAYOUT"
      ?"Layout aprovado. Pedido colocado em produção e prazo de entrega iniciado."
      :"Pedido colocado em produção. Prazo de entrega iniciado.",
    usuarioId??null,
    {data_inicio_producao:agora.toISOString(),prazo_dias_uteis:prazo,data_prevista_entrega:entrega}
  ]).catch(()=>{});

  return {
    ok:true,
    data_inicio_producao:agora,
    data_prevista_entrega:entrega
  };
}


export async function aprovarLayoutEIniciarProducao(
  client:any,
  processoId:string,
  usuarioId?:string|null
){
  await client.query(`
    UPDATE processos
       SET data_aprovacao_layout=COALESCE(data_aprovacao_layout,now()),
           layout_aprovado_por=COALESCE(layout_aprovado_por,$1),
           atualizado_em=now()
     WHERE id=$2 AND ativo=true AND fase='VENDA' AND status<>'CANCELADA'
  `,[usuarioId??null,processoId]);

  return iniciarProducaoProcesso(client,processoId,usuarioId,{
    ignorarFinanceiro:false,
    prazoDiasOverride:8,
    origem:"APROVACAO_LAYOUT"
  });
}

