import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { calcularDataPrevistaEntrega } from "@/lib/prazo";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const formaPagamento = String(body?.forma_pagamento ?? "").toUpperCase();
  const parcelas = Number(body?.parcelas_cartao ?? 1);
  const reposicao = Boolean(body?.reposicao);

  if (!["PIX","CARTAO"].includes(formaPagamento)) {
    return Response.json({ ok:false, erro:"Selecione PIX ou cartão." }, { status:400 });
  }

  if (formaPagamento === "CARTAO" && (!Number.isInteger(parcelas) || parcelas < 1 || parcelas > 3)) {
    return Response.json({ ok:false, erro:"Cartão permite de 1 a 3 parcelas." }, { status:400 });
  }

  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const atual = await client.query(
      "SELECT fase, numero, valor_total, prazo_dias_uteis FROM processos WHERE id=$1 FOR UPDATE",
      [id]
    );

    if (!atual.rowCount) throw new Error("Orçamento não encontrado.");
    if (atual.rows[0].fase !== "ORCAMENTO") throw new Error("Este orçamento já foi convertido.");

    const valorTotal = Number(atual.rows[0].valor_total ?? 0);
    const prazoDiasUteis = Number(atual.rows[0].prazo_dias_uteis ?? 0);
    const fechamento = new Date();
    const dataPrevistaEntrega = calcularDataPrevistaEntrega(fechamento, prazoDiasUteis);
    const cartaoPago = formaPagamento === "CARTAO";

    await client.query(
      `UPDATE processos
          SET fase='VENDA',
              status='LAYOUT_APROVACAO',
              data_fechamento=$1,
              data_prevista_entrega=$2,
              forma_pagamento=$3,
              parcelas_cartao=$4,
              reposicao=$5,
              valor_pago=$6,
              status_financeiro=$7,
              atualizado_em=now()
        WHERE id=$8`,
      [
        fechamento,
        dataPrevistaEntrega,
        formaPagamento,
        cartaoPago ? parcelas : null,
        reposicao,
        cartaoPago ? valorTotal : 0,
        cartaoPago ? "PAGO" : "PENDENTE",
        id,
      ]
    );

    if (cartaoPago && valorTotal > 0) {
      await client.query(
        `INSERT INTO pagamentos
          (processo_id, forma, valor, parcelas, observacao, registrado_por)
         VALUES ($1,'CARTAO',$2,$3,$4,$5)`,
        [
          id,
          valorTotal,
          parcelas,
          "Pagamento no cartão considerado quitado após autorização.",
          session.userId,
        ]
      );
    }

    await client.query(
      `INSERT INTO processo_historico
        (processo_id, tipo_evento, descricao, usuario_id, dados_anteriores, dados_novos)
       VALUES ($1,'CONVERSAO','Orçamento aprovado e convertido em venda',$2,$3,$4)`,
      [
        id,
        session.userId,
        { fase:"ORCAMENTO" },
        { fase:"VENDA", status:"LAYOUT_APROVACAO", forma_pagamento:formaPagamento, reposicao },
      ]
    );

    await client.query("COMMIT");

    return Response.json({ ok:true, numero:atual.rows[0].numero });
  } catch (error:any) {
    await client.query("ROLLBACK");
    return Response.json({ ok:false, erro:error?.message ?? "Não foi possível aprovar." }, { status:400 });
  } finally {
    client.release();
  }
}
