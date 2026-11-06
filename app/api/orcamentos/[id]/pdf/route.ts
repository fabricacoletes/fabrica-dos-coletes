import { vendedorComercialSql } from "@/lib/vendedor-comercial";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { renderizarOrcamentoPdf } from "@/lib/orcamento-pdf-renderer";

export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 const {id}=await context.params;
  const [p,itens,empresa,whatsapp]=await Promise.all([
    db.query(`
      SELECT
        p.numero,p.fase,p.reposicao,p.data_criacao,p.prazo_dias_uteis,p.observacoes,p.valor_total,p.desconto_total,p.equipe_empresa,
        p.forma_pagamento,p.parcelas_cartao,p.data_prevista_entrega,
        (SELECT COALESCE(jsonb_agg(jsonb_build_object('valor',pg.valor,'forma',pg.forma,'parcelas',pg.parcelas,'observacao',pg.observacao,'criado_em',pg.criado_em) ORDER BY pg.criado_em,pg.id),'[]'::jsonb) FROM pagamentos pg WHERE pg.processo_id=p.id) AS pagamentos,
        (SELECT COALESCE(SUM(pg.valor),0) FROM pagamentos pg WHERE pg.processo_id=p.id) AS valor_pago_atual,
        (SELECT MAX(pg.criado_em) FROM pagamentos pg WHERE pg.processo_id=p.id AND pg.valor>0) AS data_pagamento_confirmado,
        c.nome AS cliente_nome,c.equipe_empresa AS cliente_equipe_empresa,c.cpf_cnpj AS cliente_documento,c.telefone AS cliente_telefone,
        c.whatsapp AS cliente_whatsapp,c.email AS cliente_email,c.cep AS cliente_cep,
        c.logradouro AS cliente_logradouro,c.numero AS cliente_numero,c.complemento AS cliente_complemento,
        c.bairro AS cliente_bairro,c.cidade AS cliente_cidade,c.uf AS cliente_uf,
        v.nome AS vendedor_nome
      FROM processos p
      LEFT JOIN clientes c ON c.id=p.cliente_id
      LEFT JOIN vendedores v ON v.id=p.vendedor_id AND ${vendedorComercialSql('v')}
      WHERE p.id=$1 AND p.fase IN ('ORCAMENTO','VENDA') AND p.ativo=true
      LIMIT 1
    `,[id]),
    db.query(`
      SELECT
        pi.descricao,pi.quantidade,pi.valor_unitario,pi.desconto,pi.subtotal,
        pr.codigo,pr.nome AS produto_nome,pr.tamanho,pr.unidade
      FROM processo_itens pi
      LEFT JOIN produtos pr ON pr.id=pi.produto_id
      WHERE pi.processo_id=$1
      ORDER BY pi.id
    `,[id]),
    db.query("SELECT * FROM empresa_configuracao WHERE id=1").catch(()=>({rows:[] as any[]})),
    db.query(`SELECT dados_coletados,resumo_ia FROM whatsapp_threads WHERE processo_id=$1 ORDER BY atualizado_em DESC LIMIT 1`,[id]).catch(()=>({rows:[] as any[]}))
  ]);

  const o=p.rows[0];
  if(!o)return Response.json({ok:false,erro:"Orçamento não encontrado."},{status:404});

  const resposta=await renderizarOrcamentoPdf(o,itens,empresa,whatsapp);
  if(resposta.ok&&new URL(_request.url).searchParams.get("download")==="1"){
    const disposicao=resposta.headers.get("Content-Disposition")||"inline";
    resposta.headers.set("Content-Disposition",disposicao.replace(/^inline/i,"attachment"));
  }
  return resposta;
}


