import { calcularDataPrevistaEntrega } from "@/lib/prazo";
import { horarioEntregaCalendario } from "@/lib/calendar-delivery-date";
import { podeEntrarProducao } from "@/lib/financeiro";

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
      p.data_inicio_producao,p.data_prevista_entrega,p.liberacao_financeira_manual,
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
  // The visible typing appointment is authoritative, including legacy orders
  // whose process deadline is absent or differs from the calendar.
  const agendaDigitacao=!p.data_inicio_producao?(await client.query(`
    SELECT data_inicio FROM eventos_calendario
    WHERE processo_id=$1 AND origem='DIGITACAO_PEDIDO' AND ativo=true AND concluido=false
    ORDER BY atualizado_em DESC,criado_em DESC,id DESC LIMIT 1 FOR UPDATE
  `,[processoId])).rows[0]:null;
  const veioDaDigitacao=String(p.status||"").toUpperCase()==="DIGITACAO"||Boolean(agendaDigitacao);
  if(veioDaDigitacao&&!agendaDigitacao&&!p.data_prevista_entrega){
    throw new Error("Pedido em digitação sem data de entrega. Defina a data no calendário antes de iniciar a produção.");
  }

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
  const prazo=Number(options?.prazoDiasOverride??p.prazo_dias_uteis??10);
  const dataDigitacao=agendaDigitacao?new Intl.DateTimeFormat("en-CA",{timeZone:"America/Bahia",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(agendaDigitacao.data_inicio)):null;
  const manterPrevisao=Boolean(dataDigitacao)||((p.reposicao||veioDaDigitacao)&&Boolean(p.data_prevista_entrega));
  const entrega=dataDigitacao||(manterPrevisao?p.data_prevista_entrega:calcularDataPrevistaEntrega(agora,prazo));
  const inicioEvento=agendaDigitacao?.data_inicio||horarioEntregaCalendario(entrega!);

  await client.query(`
    UPDATE processos
    SET data_inicio_producao=$1,
        data_prevista_entrega=$2,
        atualizado_em=now()
    WHERE id=$3
  `,[agora,entrega,processoId]);

  const equipeEmpresa=String(p.equipe_empresa||"").trim();
  const titulo=`ENTREGA DE MATERIAL - ${equipeEmpresa||p.cliente_nome||"Cliente"} #${p.numero}`;
  const descricao=manterPrevisao
    ?`Entrega prevista do pedido #${p.numero}. Data mantida da etapa de digitação.`
    :options?.origem==="APROVACAO_LAYOUT"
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
    `,[titulo,inicioEvento,descricao,p.cliente_id??null,evento.rows[0].id]);
  }else{
    await client.query(`
      INSERT INTO eventos_calendario
        (titulo,tipo,data_inicio,data_fim,descricao,cliente_id,processo_id,origem,concluido,ativo)
      VALUES($1,'ENTREGA',$2,NULL,$3,$4,$5,'ENTREGA_AUTOMATICA',false,true)
    `,[titulo,inicioEvento,descricao,p.cliente_id??null,processoId]);
  }

  await client.query(`
    INSERT INTO processo_historico
      (processo_id,tipo_evento,descricao,usuario_id,dados_novos)
    VALUES($1,'INICIO_PRODUCAO',$2,$3,$4)
  `,[
    processoId,
    manterPrevisao
      ?"Pedido colocado em produção. Previsão de entrega mantida da digitação."
      :options?.origem==="APROVACAO_LAYOUT"
      ?"Layout aprovado. Pedido colocado em produção e prazo de entrega iniciado."
      :"Pedido colocado em produção. Prazo de entrega iniciado.",
    usuarioId??null,
    {data_inicio_producao:agora.toISOString(),prazo_dias_uteis:prazo,data_prevista_entrega:entrega,previsao_mantida_digitacao:manterPrevisao}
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
    origem:"APROVACAO_LAYOUT"
  });
}


