import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { entrouEmProducao, validarAvancoStatus } from "@/lib/processo";
import { notificarMaterialEmLoja } from "@/lib/material-em-loja-notification";
import { ensureProcessLifecycleSchema } from "@/lib/ensure-process-lifecycle-schema";
import { iniciarProducaoProcesso } from "@/lib/production-start";

const STATUS_VALIDOS = new Set([
  "LAYOUT_APROVACAO",
  "PRENSA",
  "COSTURA",
  "MATERIAL_EM_LOJA",
  "ENTREGUE",
  "CANCELADA",
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });
  }

  await ensureProcessLifecycleSchema();

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const novoStatus = String(body?.status ?? "").toUpperCase();
  const liberarFinanceiroManual = Boolean(body?.liberacao_financeira_manual);
  const motivoLiberacao = String(body?.liberacao_financeira_motivo ?? "").trim();

  if (!STATUS_VALIDOS.has(novoStatus)) {
    return Response.json({ ok:false, erro:"Status inválido." }, { status:400 });
  }

  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const processoResult = await client.query(
      `SELECT id, numero, status, valor_total, valor_pago, forma_pagamento,
              reposicao, data_inicio_producao, liberacao_financeira_manual,
              (to_jsonb(processos)->>'valor_entrada_acordado') AS entrada_acordada_lida
         FROM processos
        WHERE id=$1 AND fase='VENDA' AND ativo=true
        FOR UPDATE`,
      [id]
    );

    if (!processoResult.rowCount) {
      throw new Error("Processo não encontrado.");
    }

    const processo = processoResult.rows[0];

    const producaoIniciada=Boolean(processo.data_inicio_producao) ||
      ["PRENSA","COSTURA","MATERIAL_EM_LOJA","ENTREGUE"].includes(String(processo.status));
    if(novoStatus!==processo.status && producaoIniciada &&
      (novoStatus==="CANCELADA" || (processo.status==="CANCELADA" && novoStatus==="LAYOUT_APROVACAO"))){
      throw new Error("Pedido com produção iniciada exige procedimento específico de cancelamento ou reativação.");
    }

    if(novoStatus==="ENTREGUE"){
      const recebimentos=await client.query(
        "SELECT COALESCE(SUM(valor),0)::numeric AS total FROM pagamentos WHERE processo_id=$1",
        [id]
      );
      const totalPago=Number(recebimentos.rows[0]?.total??0);
      if(!Number.isFinite(totalPago)||Math.abs(totalPago-Number(processo.valor_pago??0))>0.005){
        throw new Error("Pagamentos divergentes do histórico de recebimentos. Confira o financeiro antes da entrega.");
      }
      processo.valor_pago=totalPago;
    }

    validarAvancoStatus({
      statusAtual: processo.status,
      novoStatus,
      formaPagamento: processo.forma_pagamento,
      valorTotal: Number(processo.valor_total ?? 0),
      valorPago: Number(processo.valor_pago ?? 0),
      reposicao: Boolean(processo.reposicao),
      liberacaoFinanceiraManual: liberarFinanceiroManual || Boolean(processo.liberacao_financeira_manual),
      valorEntradaAcordado: processo.entrada_acordada_lida == null ? null : Number(processo.entrada_acordada_lida),
    });

    const cruzandoParaProducao = entrouEmProducao(processo.status, novoStatus);

    const entradaNegociada = Number(processo.entrada_acordada_lida);
    const totalPedido = Number(processo.valor_total ?? 0);
    const entradaExigida = processo.entrada_acordada_lida != null && Number.isFinite(entradaNegociada) && entradaNegociada > 0 && entradaNegociada <= totalPedido
      ? entradaNegociada : totalPedido * 0.6;
    const entradaPadrao =
      processo.forma_pagamento === "PIX" &&
      !processo.reposicao &&
      Number(processo.valor_pago ?? 0) + 0.005 >= entradaExigida;

    const precisaRegistrarExcecao =
      cruzandoParaProducao &&
      processo.forma_pagamento === "PIX" &&
      !processo.reposicao &&
      !entradaPadrao &&
      liberarFinanceiroManual;

    if (precisaRegistrarExcecao) {
      if (!motivoLiberacao) {
        throw new Error("Informe o motivo da liberação financeira manual.");
      }

      await client.query(
        `UPDATE processos
            SET liberacao_financeira_manual=true,
                liberacao_financeira_motivo=$1,
                liberacao_financeira_por=$2,
                liberacao_financeira_em=now()
          WHERE id=$3`,
        [motivoLiberacao, session.userId, id]
      );

      await client.query(
        `INSERT INTO processo_historico
          (processo_id, tipo_evento, descricao, usuario_id, dados_novos)
         VALUES ($1,'LIBERACAO_FINANCEIRA',$2,$3,$4)`,
        [
          id,
          "Produção liberada manualmente com PIX abaixo da entrada exigida",
          session.userId,
          {
            valor_total: Number(processo.valor_total ?? 0),
            valor_pago: Number(processo.valor_pago ?? 0),
            motivo: motivoLiberacao,
          },
        ]
      );
    }

    if (cruzandoParaProducao) {
      // A função central realiza validação financeira,
      // mudança para PRENSA e início do prazo na mesma transação.
      await iniciarProducaoProcesso(client,id,session.userId);
    } else {
      await client.query(
        "UPDATE processos SET status=$1, atualizado_em=now() WHERE id=$2",
        [novoStatus, id]
      );
    }

    await client.query(
      `INSERT INTO processo_historico
        (processo_id, tipo_evento, descricao, usuario_id, dados_anteriores, dados_novos)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        id,
        "STATUS",
        `Status alterado para ${novoStatus}`,
        session.userId,
        { status: processo.status },
        { status: novoStatus },
      ]
    );

    if(novoStatus==="ENTREGUE" && processo.status!=="ENTREGUE"){
      await client.query(`
        UPDATE eventos_calendario
           SET concluido=true,atualizado_em=now()
         WHERE processo_id=$1
           AND origem IN ('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA')
           AND ativo=true AND concluido=false
      `,[id]);
    }

    if(processo.status==="ENTREGUE" && ["LAYOUT_APROVACAO","PRENSA","COSTURA","MATERIAL_EM_LOJA"].includes(String(novoStatus))){
      await client.query(`UPDATE eventos_calendario SET concluido=false,atualizado_em=now()
        WHERE processo_id=$1 AND origem IN ('ENTREGA_AUTOMATICA','ENTREGA_AJUSTADA') AND ativo=true`,[id]);
    }
    await client.query("COMMIT");

    let avisoRetirada:any=null;
    if(processo.status!=="ENTREGUE"&&processo.status!=="MATERIAL_EM_LOJA"&&novoStatus==="MATERIAL_EM_LOJA"){
      avisoRetirada=await notificarMaterialEmLoja(id,session.userId,session.nome).catch((error:any)=>({
        ok:false,
        error:error?.message??"Falha ao enviar aviso de retirada"
      }));
    }

    return Response.json({
      ok:true,
      status:novoStatus,
      aviso_retirada:avisoRetirada
    });
  } catch (error:any) {
    await client.query("ROLLBACK");
    return Response.json(
      { ok:false, erro:error?.message ?? "Não foi possível alterar o status." },
      { status:400 }
    );
  } finally {
    client.release();
  }
}

