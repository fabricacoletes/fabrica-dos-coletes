import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { movimentarEstoque } from "@/lib/estoque";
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
              reposicao, valor_entrada_acordado, estoque_baixado_em, liberacao_financeira_manual
         FROM processos
        WHERE id=$1
        FOR UPDATE`,
      [id]
    );

    if (!processoResult.rowCount) {
      throw new Error("Processo não encontrado.");
    }

    const processo = processoResult.rows[0];

    validarAvancoStatus({
      statusAtual: processo.status,
      novoStatus,
      formaPagamento: processo.forma_pagamento,
      valorTotal: Number(processo.valor_total ?? 0),
      valorPago: Number(processo.valor_pago ?? 0),
      reposicao: Boolean(processo.reposicao),
      valorEntradaAcordado:processo.valor_entrada_acordado==null?null:Number(processo.valor_entrada_acordado),
      liberacaoFinanceiraManual: liberarFinanceiroManual || Boolean(processo.liberacao_financeira_manual),
    });

    const cruzandoParaProducao = entrouEmProducao(processo.status, novoStatus);

    const entradaPadrao =
      processo.forma_pagamento === "PIX" &&
      !processo.reposicao &&
      Number(processo.valor_pago ?? 0) + 0.005 >= Number(processo.valor_entrada_acordado ?? 0);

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
          "Liberação financeira manual solicitada abaixo da entrada acordada",
          session.userId,
          {
            valor_total: Number(processo.valor_total ?? 0),
            valor_pago: Number(processo.valor_pago ?? 0),
            motivo: motivoLiberacao,
          },
        ]
      );
    }

    if (cruzandoParaProducao && !processo.estoque_baixado_em) {
      const itens = await client.query(
        `SELECT produto_id, SUM(quantidade)::numeric AS quantidade
           FROM processo_itens
          WHERE processo_id=$1
            AND produto_id IS NOT NULL
          GROUP BY produto_id`,
        [id]
      );

      for (const item of itens.rows) {
        await movimentarEstoque(client, {
          produtoId: item.produto_id,
          tipo: "SAIDA_AUTOMATICA",
          quantidade: Number(item.quantidade),
          usuarioId: session.userId,
          observacao: `Saída automática ao liberar processo #${processo.numero} para produção`,
        });
      }

      await client.query(
        "UPDATE processos SET estoque_baixado_em=now() WHERE id=$1",
        [id]
      );
    }

    await client.query(
      "UPDATE processos SET status=$1, atualizado_em=now() WHERE id=$2",
      [novoStatus, id]
    );

    if(cruzandoParaProducao){
      await iniciarProducaoProcesso(client,id,session.userId);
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

    await client.query("COMMIT");

    let avisoRetirada:any=null;
    if(processo.status!=="MATERIAL_EM_LOJA"&&novoStatus==="MATERIAL_EM_LOJA"){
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
