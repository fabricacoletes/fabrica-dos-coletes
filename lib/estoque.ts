import type { PoolClient } from "pg";

export async function movimentarEstoque(
  client: PoolClient,
  args: {
    produtoId: string;
    tipo: "ENTRADA" | "SAIDA_AUTOMATICA" | "AJUSTE_MANUAL";
    quantidade: number;
    fornecedorId?: string | null;
    valor?: number | null;
    usuarioId?: string | null;
    observacao?: string | null;
  }
) {
  const { produtoId, tipo, quantidade } = args;

  const atualResult = await client.query(
    "SELECT quantidade_atual FROM estoque WHERE produto_id=$1 FOR UPDATE",
    [produtoId]
  );

  const atual = Number(atualResult.rows[0]?.quantidade_atual ?? 0);
  let novo = atual;

  if (tipo === "ENTRADA") novo = atual + quantidade;
  if (tipo === "SAIDA_AUTOMATICA") novo = atual - quantidade;
  if (tipo === "AJUSTE_MANUAL") novo = quantidade;

  if (tipo === "SAIDA_AUTOMATICA" && novo < 0) {
    throw new Error("Estoque insuficiente para realizar a saída automática.");
  }

  await client.query(
    `INSERT INTO estoque (produto_id, quantidade_atual, atualizado_em)
     VALUES ($1,$2,now())
     ON CONFLICT (produto_id)
     DO UPDATE SET quantidade_atual=EXCLUDED.quantidade_atual, atualizado_em=now()`,
    [produtoId, novo]
  );

  const movimentoQuantidade =
    tipo === "AJUSTE_MANUAL" ? novo - atual : quantidade;

  await client.query(
    `INSERT INTO movimentacoes_estoque
      (produto_id, tipo, quantidade, fornecedor_id, valor, usuario_id, observacao)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      produtoId,
      tipo,
      movimentoQuantidade,
      args.fornecedorId ?? null,
      args.valor ?? null,
      args.usuarioId ?? null,
      args.observacao ?? null,
    ]
  );

  return { anterior: atual, atual: novo };
}
