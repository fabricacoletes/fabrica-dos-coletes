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

  if(!Number.isFinite(quantidade)||quantidade<0||(tipo!=="ENTRADA"&&tipo!=="SAIDA_AUTOMATICA"&&tipo!=="AJUSTE_MANUAL")){
    throw new Error("Quantidade ou tipo de movimentação inválidos.");
  }

  // A primeira movimentação também precisa de uma linha bloqueável.
  // O INSERT concorrente espera a resolução da chave única produto_id.
  await client.query(
    "INSERT INTO estoque (produto_id,quantidade_atual,atualizado_em) VALUES ($1,0,now()) ON CONFLICT (produto_id) DO NOTHING",
    [produtoId]
  );
  const atualResult=await client.query(
    "SELECT quantidade_atual FROM estoque WHERE produto_id=$1 FOR UPDATE",
    [produtoId]
  );
  if(atualResult.rowCount!==1)throw new Error("Saldo do produto indisponível.");
  const atualTexto=String(atualResult.rows[0].quantidade_atual);
  // PostgreSQL NUMERIC executa o cálculo e evita erros de ponto flutuante JS.
  const novoResult=await client.query(
    `UPDATE estoque SET quantidade_atual=CASE
       WHEN $2='ENTRADA' THEN quantidade_atual+$3::numeric
       WHEN $2='SAIDA_AUTOMATICA' THEN quantidade_atual-$3::numeric
       ELSE $3::numeric END,
       atualizado_em=now()
     WHERE produto_id=$1
       AND ($2<>'SAIDA_AUTOMATICA' OR quantidade_atual >= $3::numeric)
     RETURNING quantidade_atual`,
    [produtoId,tipo,String(quantidade)]
  );
  if(novoResult.rowCount!==1)throw new Error("Estoque insuficiente para realizar a saída automática.");
  const novoTexto=String(novoResult.rows[0].quantidade_atual);
  const movimentoQuantidade=tipo==="AJUSTE_MANUAL"
    ?(await client.query("SELECT ($1::numeric-$2::numeric)::text AS diferenca",[novoTexto,atualTexto])).rows[0].diferenca
    :String(quantidade);
  const atual=Number(atualTexto),novo=Number(novoTexto);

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
