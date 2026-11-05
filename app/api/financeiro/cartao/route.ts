import { createHash } from "crypto";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { dataCalendario } from "@/lib/data-calendario";
import { ensureFinanceSchema } from "@/lib/ensure-finance-schema";

export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await ensureFinanceSchema();

  const [pendentes, repasses] = await Promise.all([
    db.query(`
      SELECT
        p.id, p.numero, p.valor_total, p.parcelas_cartao, p.data_fechamento,
        c.nome AS cliente_nome,
        COALESCE(SUM(COALESCE(rc.valor_bruto, rc.valor)),0) AS repassado,
        GREATEST(p.valor_total-COALESCE(SUM(COALESCE(rc.valor_bruto, rc.valor)),0),0) AS saldo_repasse
      FROM processos p
      LEFT JOIN clientes c ON c.id=p.cliente_id
      LEFT JOIN repasses_cartao rc ON rc.processo_id=p.id
      WHERE p.fase='VENDA'
        AND p.ativo=true
        AND p.status <> 'CANCELADA'
        AND p.forma_pagamento IN ('CARTAO','CARTAO_DEBITO')
      GROUP BY p.id, c.nome
      HAVING GREATEST(p.valor_total-COALESCE(SUM(COALESCE(rc.valor_bruto, rc.valor)),0),0) > 0
      ORDER BY p.numero DESC
    `),
    db.query(`
      SELECT
        rc.id, rc.processo_id,
        COALESCE(rc.valor_bruto, rc.valor) AS valor_bruto,
        COALESCE(rc.valor_liquido, rc.valor) AS valor_liquido,
        COALESCE(rc.taxa,0) AS taxa,
        COALESCE(rc.modo_taxa,'LIQUIDO') AS modo_taxa,
        rc.data_repasse, rc.observacao, rc.criado_em,
        p.numero AS processo_numero, c.nome AS cliente_nome, v.nome AS registrado_por_nome
      FROM repasses_cartao rc
      LEFT JOIN processos p ON p.id=rc.processo_id
      LEFT JOIN clientes c ON c.id=p.cliente_id
      LEFT JOIN vendedores v ON v.id=rc.registrado_por
      ORDER BY rc.data_repasse DESC, rc.criado_em DESC
      LIMIT 200
    `)
  ]);

  return Response.json({ pendentes:pendentes.rows, repasses:repasses.rows, usuario_id:session.userId });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  const body = await request.json().catch(()=>null);
  const processoId = String(body?.processo_id ?? "");
  const key = body?.solicitacao_id;
  if (typeof key !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) {
    return Response.json({ok:false,erro:"Atualize a página para identificar a solicitação."},{status:400});
  }
  const modoTaxa = String(body?.modo_taxa ?? "LIQUIDO").toUpperCase();
  const valorBruto = Number(body?.valor_bruto);
  const dataRepasse = String(body?.data_repasse ?? "");

  if (!["LIQUIDO","SEPARAR"].includes(modoTaxa)) {
    return Response.json({ ok:false, erro:"Modo de taxa inválido." }, { status:400 });
  }

  if (!processoId || !Number.isFinite(valorBruto) || valorBruto <= 0 || !dataRepasse) {
    return Response.json({ ok:false, erro:"Pedido, valor bruto e data do repasse são obrigatórios." }, { status:400 });
  }

  const centavosValidos = (valor:number) => Number.isFinite(valor) && Math.abs(valor*100-Math.round(valor*100)) < 0.000001;
  if (!centavosValidos(valorBruto) || dataCalendario(dataRepasse) !== dataRepasse) {
    return Response.json({ok:false,erro:"Informe valores em centavos e uma data válida."},{status:400});
  }

  let taxa = 0;
  let valorLiquido = valorBruto;

  if (modoTaxa === "LIQUIDO") {
    valorLiquido = Number(body?.valor_liquido);
    if (!Number.isFinite(valorLiquido) || valorLiquido <= 0 || valorLiquido > valorBruto) {
      return Response.json({ ok:false, erro:"Informe o valor líquido efetivamente recebido." }, { status:400 });
    }
    taxa = Math.max(0, valorBruto - valorLiquido);
  } else {
    taxa = Number(body?.taxa ?? 0);
    if (!Number.isFinite(taxa) || taxa < 0 || taxa >= valorBruto) {
      return Response.json({ ok:false, erro:"Informe uma taxa válida, menor que o valor bruto." }, { status:400 });
    }
    valorLiquido = valorBruto - taxa;
  }

  if (!centavosValidos(valorLiquido) || !centavosValidos(taxa)) {
    return Response.json({ok:false,erro:"Valores do repasse devem ter no máximo duas casas decimais."},{status:400});
  }
  taxa = Math.round(taxa*100)/100;
  valorLiquido = Math.round(valorLiquido*100)/100;
  const observation = String(body?.observacao || "").trim() || null;
  const hash = createHash("sha256").update(JSON.stringify({
    valorBruto,valorLiquido,taxa,modoTaxa,dataRepasse,observacao:observation
  })).digest("hex");
  await ensureFinanceSchema();
  const client = await db.connect();
  let commitStarted = false;

  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '3s'");

    const processo = await client.query(
      `SELECT id, valor_total
         FROM processos
        WHERE id=$1 AND fase='VENDA' AND forma_pagamento IN ('CARTAO','CARTAO_DEBITO')
          AND ativo=true AND status <> 'CANCELADA'
        FOR UPDATE`,
      [processoId]
    );

    if (!processo.rowCount) throw new Error("Venda no cartão não encontrada.");

    const prior = await client.query(
      "SELECT solicitacao_hash, solicitacao_resultado, registrado_por FROM repasses_cartao WHERE processo_id=$1 AND solicitacao_id=$2",
      [processoId,key]
    );
    if (prior.rowCount) {
      if (String(prior.rows[0].registrado_por) !== String(session.userId)) {
        await client.query("ROLLBACK");
        return Response.json({ok:false,erro:"Esta solicitação pertence a outro usuário."},{status:409});
      }
      if (prior.rows[0].solicitacao_hash !== hash) {
        await client.query("ROLLBACK");
        return Response.json({ok:false,erro:"Solicitação já utilizada com dados diferentes."},{status:409});
      }
      await client.query("ROLLBACK");
      return Response.json({...prior.rows[0].solicitacao_resultado,ja_registrado:true});
    }

    const soma = await client.query(
      "SELECT COALESCE(SUM(COALESCE(valor_bruto, valor)),0) AS total FROM repasses_cartao WHERE processo_id=$1",
      [processoId]
    );

    const total = Number(processo.rows[0].valor_total ?? 0);
    const repassado = Number(soma.rows[0].total ?? 0);
    if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(repassado) || repassado < 0 || repassado > total + 0.005) {
      throw new Error("Histórico de repasses divergente. Confira os lançamentos antes de prosseguir.");
    }
    const saldo = Math.max(0,total-repassado);

    if (valorBruto > saldo + 0.005) {
      throw new Error("O valor bruto liquidado é maior que o saldo ainda não repassado da venda.");
    }

    const resultado = {
      ok:true,valor_bruto:valorBruto,valor_liquido:valorLiquido,taxa,
      repassado:Math.round((repassado+valorBruto)*100)/100,
      saldo:Math.max(0,Math.round((total-repassado-valorBruto)*100)/100)
    };
    await client.query(
      `INSERT INTO repasses_cartao
        (processo_id, valor, valor_bruto, valor_liquido, taxa, modo_taxa,
         data_repasse, observacao, registrado_por, solicitacao_id, solicitacao_hash, solicitacao_resultado)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        processoId,
        valorLiquido,
        valorBruto,
        valorLiquido,
        taxa,
        modoTaxa,
        dataRepasse,
        observation,
        session.userId,key,hash,JSON.stringify(resultado)
      ]
    );

    commitStarted = true;
    await client.query("COMMIT");
    return Response.json(resultado);
  } catch (error:any) {
    await client.query("ROLLBACK").catch(()=>{});
    if (commitStarted) return Response.json({ok:false,resultado_incerto:true,erro:"Não foi possível confirmar o resultado. Reenvie a mesma solicitação para consultar sem duplicar o repasse."},{status:503});
    return Response.json({ ok:false, erro:error?.message ?? "Não foi possível registrar o repasse." }, { status:400 });
  } finally {
    client.release();
  }
}
