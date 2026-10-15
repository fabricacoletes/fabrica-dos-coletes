import { calcularDataPrevistaEntrega } from "@/lib/prazo";
import { podeEntrarProducao } from "@/lib/financeiro";
import { movimentarEstoque } from "@/lib/estoque";

const STATUS_PRODUCAO=new Set(["PRENSA","COSTURA","MATERIAL_EM_LOJA","ENTREGUE"]);

export async function iniciarProducaoProcesso(
  client:any,
  processoId:string,
  usuarioId?:string|null,
  options?:{
    prazoDiasOverride?:number;
    origem?:string;
  }
){
  const r=await client.query(`
    SELECT
      p.id,p.numero,p.status,p.valor_total,p.valor_pago,p.forma_pagamento,p.reposicao,
      p.estoque_baixado_em,p.data_inicio_producao,p.data_prevista_entrega,p.liberacao_financeira_manual,
      p.prazo_dias_uteis,p.cliente_id,p.equipe_empresa,c.nome AS cliente_nome,
      (to_jsonb(p)->>'valor_entrada_acordado') AS entrada_acordada_lida
    FROM processos p
    LEFT JOIN clientes c ON c.id=p.cliente_id
    WHERE p.id=$1 AND p.ativo=true AND p.fase='VENDA'
    FOR UPDATE OF p
  `,[processoId]);
  if(!r.rowCount)throw new Error("Venda não encontrada.");

  const p=r.rows[0];
  const jaEmProducao=STATUS_PRODUCAO.has(String(p.status||"").toUpperCase());

  if(!jaEmProducao){
    // A linha do pedido já está bloqueada: recebimentos manuais usam a mesma
    // trava, impedindo uma liberação com saldo divergente durante concorrência.
    const recebimentos=await client.query(
      "SELECT COALESCE(SUM(valor),0)::numeric AS total FROM pagamentos WHERE processo_id=$1",
      [processoId]
    );
    const totalPago=Number(recebimentos.rows[0]?.total??0);
    const pagoArmazenado=Number(p.valor_pago??0);
    const valorTotal=Number(p.valor_total??0);
    if(!Number.isFinite(totalPago)||!Number.isFinite(pagoArmazenado)||
       Math.abs(totalPago-pagoArmazenado)>0.005){
      throw new Error("Pagamentos divergentes do histórico de recebimentos. Confira o financeiro antes de liberar a produção.");
    }
    if(totalPago<0||totalPago>valorTotal+0.005){
      throw new Error("Recebimentos incompatíveis com o valor total do pedido.");
    }
    const liberado=podeEntrarProducao({
      formaPagamento:p.forma_pagamento,
      valorTotal:Number(p.valor_total??0),
      valorPago:Number(p.valor_pago??0),
      reposicao:Boolean(p.reposicao),
      valorEntradaAcordado:p.entrada_acordada_lida == null ? null : Number(p.entrada_acordada_lida)
    });
    const excecaoManualRegistrada =
      p.forma_pagamento === "PIX" &&
      !Boolean(p.reposicao) &&
      p.liberacao_financeira_manual === true &&
      Number(p.valor_pago??0) > 0 &&
      Number(p.valor_total??0) > 0;
    if(!liberado && !excecaoManualRegistrada){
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

  const agora=new Date();
  const prazo=Number(options?.prazoDiasOverride??p.prazo_dias_uteis??8);
  const entrega=calcularDataPrevistaEntrega(agora,prazo);

  await client.query(`
    UPDATE processos
    SET data_inicio_producao=$1,
        data_prevista_entrega=$2,
        atualizado_em=now()
    WHERE id=$3
  `,[agora,entrega,processoId]);

  const equipeEmpresa=String(p.equipe_empresa||"").trim();
  const titulo=equipeEmpresa||`Pedido #${p.numero} - ${p.cliente_nome||"Cliente"}`;
  const descricao=options?.origem==="APROVACAO_LAYOUT"
    ?`Entrega prevista do pedido #${p.numero}, calculada em ${prazo} dias úteis a partir da aprovação do layout.`
    :`Entrega prevista do pedido #${p.numero}, calculada em ${prazo} dias úteis a partir da entrada em produção.`;

  const evento=await client.query(`
    SELECT id
    FROM eventos_calendario
    WHERE processo_id=$1 AND origem='ENTREGA_AUTOMATICA'
    ORDER BY criado_em DESC
    LIMIT 1
  `,[processoId]);

  if(evento.rowCount){
    await client.query(`
      UPDATE eventos_calendario
      SET titulo=$1,tipo='ENTREGA',data_inicio=$2,data_fim=NULL,descricao=$3,
          cliente_id=$4,concluido=false,ativo=true,atualizado_em=now()
      WHERE id=$5
    `,[titulo,entrega,descricao,p.cliente_id??null,evento.rows[0].id]);
  }else{
    await client.query(`
      INSERT INTO eventos_calendario
        (titulo,tipo,data_inicio,data_fim,descricao,cliente_id,processo_id,origem,concluido,ativo)
      VALUES($1,'ENTREGA',$2,NULL,$3,$4,$5,'ENTREGA_AUTOMATICA',false,true)
    `,[titulo,entrega,descricao,p.cliente_id??null,processoId]);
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
  ]);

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
     WHERE id=$2 AND ativo=true AND fase='VENDA'
  `,[usuarioId??null,processoId]);

  return iniciarProducaoProcesso(client,processoId,usuarioId,{
    prazoDiasOverride:8,
    origem:"APROVACAO_LAYOUT"
  });
}
