import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";

export async function GET() {
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const [estoque, movimentacoes, fornecedores] = await Promise.all([
    db.query(`
      SELECT
        p.id AS produto_id,
        p.codigo,
        p.nome,
        p.unidade,
        p.ativo,
        COALESCE(e.quantidade_atual,0) AS quantidade_atual,
        e.atualizado_em
      FROM produtos p
      LEFT JOIN estoque e ON e.produto_id=p.id
      ORDER BY p.nome, p.codigo
    `),
    db.query(`
      SELECT
        m.id, m.produto_id, m.tipo, m.quantidade, m.valor, m.observacao, m.criado_em,
        p.codigo, p.nome AS produto_nome,
        f.nome_razao_social AS fornecedor_nome,
        v.nome AS usuario_nome
      FROM movimentacoes_estoque m
      JOIN produtos p ON p.id=m.produto_id
      LEFT JOIN fornecedores f ON f.id=m.fornecedor_id
      LEFT JOIN vendedores v ON v.id=m.usuario_id
      ORDER BY m.criado_em DESC
      LIMIT 100
    `),
    db.query(`
      SELECT id, nome_razao_social
      FROM fornecedores
      WHERE ativo=true
      ORDER BY nome_razao_social
    `)
  ]);

  return Response.json({
    estoque: estoque.rows,
    movimentacoes: movimentacoes.rows,
    fornecedores: fornecedores.rows,
  });
}
