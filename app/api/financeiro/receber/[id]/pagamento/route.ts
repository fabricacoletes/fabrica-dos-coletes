import {falharRespostaFinanceiroUI78} from "@/lib/homologacao-financeiro-quitacao-ui";
import {validarRazaoManual} from "@/lib/manual-payment-balance";
import {falharRespostaFinanceiroUI71} from "@/lib/homologacao-financeiro-ui";
import {ensureManualPaymentIdempotencySchema,manualPaymentHash} from "@/lib/manual-payment-idempotency";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureFinanceSchema } from "@/lib/ensure-finance-schema";

export async function POST(
  request: Request,
  context: { params: Promise<{ id:string }> }
) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  await ensureFinanceSchema();

  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const valor = Number(body?.valor);

  if ((typeof body?.valor !== "number" && typeof body?.valor !== "string") || !Number.isFinite(valor) || valor <= 0 || !Number.isSafeInteger(Math.round(valor * 100)) || Math.abs(valor * 100 - Math.round(valor * 100)) > 1e-7) {
    return Response.json({ ok:false, erro:"Informe um valor válido." }, { status:400 });
  }

  const chave=body?.solicitacao_id;
  if(chave!==undefined && (typeof chave!=="string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(chave)))return Response.json({ok:false,erro:"Chave de solicitação inválida."},{status:400});
  const observacao=body?.observacao==null||body.observacao===""?null:String(body.observacao);
  const hash=manualPaymentHash(valor,observacao);
  await ensureManualPaymentIdempotencySchema();
  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const atual = await client.query(
      `SELECT valor, COALESCE(valor_pago,0) AS valor_pago
         FROM contas_receber
        WHERE id=$1 AND COALESCE(origem,'MANUAL')='MANUAL'
        FOR UPDATE`,
      [id]
    );

    if (!atual.rowCount) throw new Error("Conta a receber não encontrada.");

    await validarRazaoManual(client,"receber",{id,valor:atual.rows[0].valor,valor_pago:atual.rows[0].valor_pago});
    if(chave){
      const anterior=(await client.query("SELECT solicitacao_hash,solicitacao_resposta FROM recebimentos_manuais WHERE conta_receber_id=$1 AND solicitacao_id=$2",[id,chave])).rows[0];
      if(anterior){
        if(anterior.solicitacao_hash!==hash){await client.query("ROLLBACK");return Response.json({ok:false,erro:"A chave já foi usada com dados diferentes."},{status:409});}
        if(!anterior.solicitacao_resposta)throw new Error("Solicitação sem resposta registrada; confira o lançamento.");
        await client.query("COMMIT");await falharRespostaFinanceiroUI71("receber",id,session.userId,chave,true);await falharRespostaFinanceiroUI78("receber",id,session.userId,chave,true);return Response.json({...anterior.solicitacao_resposta,repetido:true});
      }
    }
    const total = Number(atual.rows[0].valor);
    const pago = Number(atual.rows[0].valor_pago);
    const saldo = Math.max(0, total - pago);

    if (valor > saldo + 0.005) {
      throw new Error("O valor recebido é maior que o saldo da conta.");
    }

    const novoPago = Math.min(total, pago + valor);
    const status = novoPago + 0.005 >= total ? "PAGO" : "PARCIAL";

    await client.query(
      `INSERT INTO recebimentos_manuais
        (conta_receber_id, valor, observacao, registrado_por, solicitacao_id, solicitacao_hash, solicitacao_resposta)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [id, valor, observacao, session.userId, chave||null, chave?hash:null, chave?JSON.stringify({ok:true,valor_pago:novoPago,saldo:Math.max(0,total-novoPago),status}):null]
    );

    await client.query(
      `UPDATE contas_receber
          SET valor_pago=$1, status=$2, atualizado_em=now()
        WHERE id=$3`,
      [novoPago, status, id]
    );

    await client.query("COMMIT");
    if(await falharRespostaFinanceiroUI71("receber",id,session.userId,chave)||await falharRespostaFinanceiroUI78("receber",id,session.userId,chave))return Response.json({ok:false,erro:"Resposta incerta de homologação. Repita a confirmação neste modal, mantendo os mesmos dados."},{status:503});

    return Response.json({
      ok:true,
      valor_pago:novoPago,
      saldo:Math.max(0,total-novoPago),
      status,
    });
  } catch (error:any) {
    await client.query("ROLLBACK");
    return Response.json({ ok:false, erro:error?.message ?? "Não foi possível registrar o recebimento." }, { status:400 });
  } finally {
    client.release();
  }
}

