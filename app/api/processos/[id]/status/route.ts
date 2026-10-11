import {falharStatusProducaoUI92} from "@/lib/homologacao-producao-status";
import { validarSaldoRegistrado } from "@/lib/payment-balance";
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

  if (!STATUS_VALIDOS.has(novoStatus)) {
    return Response.json({ ok:false, erro:"Status inválido." }, { status:400 });
  }

  const anterior=body?.status_anterior;
  if(anterior!==undefined&&(typeof anterior!=="string"||!STATUS_VALIDOS.has(anterior.toUpperCase())))return Response.json({ok:false,erro:"Status anterior inválido."},{status:400});

  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const processoResult = await client.query(
      `SELECT id, numero, status, valor_total, valor_pago, forma_pagamento,
              reposicao, valor_entrada_acordado, estoque_baixado_em, liberacao_financeira_manual
         FROM processos
        WHERE id=$1 AND fase='VENDA' AND ativo=true
        FOR UPDATE`,
      [id]
    );

    if (!processoResult.rowCount) {
      throw new Error("Processo não encontrado.");
    }

    const processo = processoResult.rows[0];
    if(anterior!==undefined&&processo.status!==anterior.toUpperCase()){
      await client.query("ROLLBACK");return Response.json({ok:false,erro:"O status foi alterado por outro atendimento. Atualize a lista antes de salvar."},{status:409});
    }
    if(["PRENSA","COSTURA","MATERIAL_EM_LOJA","ENTREGUE"].includes(novoStatus))await validarSaldoRegistrado(client,processo);

    validarAvancoStatus({
      statusAtual: processo.status,
      novoStatus,
      formaPagamento: processo.forma_pagamento,
      valorTotal: Number(processo.valor_total ?? 0),
      valorPago: Number(processo.valor_pago ?? 0),
      reposicao: Boolean(processo.reposicao),
      valorEntradaAcordado:processo.valor_entrada_acordado==null?null:Number(processo.valor_entrada_acordado),
    });

    const cruzandoParaProducao = entrouEmProducao(processo.status, novoStatus);

    // Produção valida o acordo financeiro e faz uma única baixa de estoque.
    // Executar antes da mudança de status evita contornar a validação.
    if(cruzandoParaProducao){
      await iniciarProducaoProcesso(client,id,session.userId);
    }

    await client.query(
      "UPDATE processos SET status=$1, atualizado_em=now() WHERE id=$2",
      [novoStatus, id]
    );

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

    if(await falharStatusProducaoUI92(session.userId,id,novoStatus))return Response.json({ok:false,erro:"Resposta do status fictício temporariamente indisponível."},{status:503});
    let avisoRetirada:any=null;
    if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"&&processo.status!=="MATERIAL_EM_LOJA"&&novoStatus==="MATERIAL_EM_LOJA"){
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

