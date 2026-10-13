import {ensurePaymentIdempotencySchema,paymentRequestHash} from "@/lib/payment-idempotency";
import {falharRespostaFixture} from "@/lib/homologacao-response-fault";
import {falharLeituraFixture} from "@/lib/homologacao-modal-fault";
import {aguardarFixtureModal} from "@/lib/homologacao-modal-delay";
export const runtime = "nodejs";

import path from "path";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { calcularStatusFinanceiro } from "@/lib/financeiro";
import {validateAttachment,persistAttachment} from "@/lib/process-attachment";

const UPLOAD_DIR = process.env.UPLOAD_DIR || "/data/uploads";
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const TIPOS = new Set(["application/pdf", "image/jpeg", "image/png"]);

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const { id } = await context.params;

  const [processo, pagamentos] = await Promise.all([
    db.query(
      `SELECT id, numero, valor_total, valor_pago, status_financeiro, forma_pagamento,
              parcelas_cartao, reposicao
         FROM processos
        WHERE id=$1
        LIMIT 1`,
      [id]
    ),
    db.query(
      `SELECT p.id, p.forma, p.valor, p.parcelas, p.comprovante_nome,
              p.observacao, p.criado_em, v.nome AS registrado_por_nome
         FROM pagamentos p
         LEFT JOIN vendedores v ON v.id=p.registrado_por
        WHERE p.processo_id=$1
        ORDER BY p.criado_em DESC`,
      [id]
    )
  ]);

  if (!processo.rowCount) {
    return Response.json({ ok:false, erro:"Processo não encontrado." }, { status:404 });
  }

  await aguardarFixtureModal(id,session.userId);
  if(await falharLeituraFixture(id,session.userId,"PAGAMENTO"))return Response.json({ok:false,erro:"Falha de leitura fictícia UI53; recarregue sem repetir a gravação."},{status:503});
  const row = processo.rows[0];
  const total = Number(row.valor_total ?? 0);
  const pago = pagamentos.rows.reduce((s:number,p:any)=>s+Number(p.valor||0),0);
  const status = calcularStatusFinanceiro(total,pago);

  // Leitura sem efeito colateral: ajustes financeiros ocorrem apenas em transações de escrita.

  return Response.json({
    processo: {
      ...row,
      valor_total: total,
      valor_pago: pago,
      status_financeiro: status,
      saldo: Math.max(0, total - pago),
    },
    pagamentos: pagamentos.rows,
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) return Response.json({ ok:false, erro:"Não autorizado." }, { status:401 });

  const { id } = await context.params;
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))return Response.json({ok:false,erro:"Identificador de processo inválido."},{status:400});
  let form:FormData;
  try{form=await request.formData();}catch{return Response.json({ok:false,erro:"Formulário de pagamento inválido."},{status:400});}

  const forma = String(form.get("forma") ?? "").toUpperCase();
  const valorInformado = Number(form.get("valor") ?? 0);
  const parcelasInformadas = Number(form.get("parcelas") ?? 1);
  const observacao = String(form.get("observacao") ?? "").trim() || null;
  const arquivo = form.get("comprovante");
  const solicitacaoId=String(form.get("solicitacao_id")??"").trim()||null;
  if(solicitacaoId&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(solicitacaoId))return Response.json({ok:false,erro:"Identificador de solicitação inválido."},{status:400});
  // Nunca permitir gravação de pagamento sobre orçamento ou venda inativa.

  if (!["PIX","CARTAO"].includes(forma)) {
    return Response.json({ ok:false, erro:"Forma de pagamento inválida." }, { status:400 });
  }

  if (forma === "CARTAO" && (!Number.isInteger(parcelasInformadas) || parcelasInformadas < 1 || parcelasInformadas > 3)) {
    return Response.json({ ok:false, erro:"Cartão de crédito permite de 1 a 3 parcelas." }, { status:400 });
  }

  if (forma === "PIX") {
    const centavos = Math.round(valorInformado * 100);
    if (!Number.isFinite(valorInformado) || valorInformado <= 0 || !Number.isSafeInteger(centavos) || centavos < 1 || Math.abs(valorInformado * 100 - centavos) > 0.0000001) {
      return Response.json({ok:false,erro:"Informe um valor PIX positivo com no máximo duas casas decimais."},{status:400});
    }
  }

  let comprovanteNome: string | null = null;
  let comprovantePath: string | null = null;

  if (arquivo instanceof File && arquivo.size > 0) {
    if (arquivo.size > MAX_FILE_SIZE) {
      return Response.json({ ok:false, erro:"O comprovante deve ter no máximo 10 MB." }, { status:400 });
    }

    if (!TIPOS.has(arquivo.type)) {
      return Response.json({ ok:false, erro:"Comprovante deve ser PDF, JPG ou PNG." }, { status:400 });
    }

    const erro=validateAttachment(arquivo,"OUTRO");
    if(erro)return Response.json({ok:false,erro},{status:400});
    comprovanteNome=arquivo.name;
  }

  await ensurePaymentIdempotencySchema();
  const solicitacaoHash=solicitacaoId?await paymentRequestHash(forma,valorInformado,parcelasInformadas,observacao,arquivo):null;
  const client = await db.connect();

  try {
    await client.query("BEGIN");

    const processoResult = await client.query(
      `SELECT id, valor_total, valor_pago, forma_pagamento, reposicao
         FROM processos
        WHERE id=$1 AND fase='VENDA' AND ativo=true AND status<>'CANCELADA'
        FOR UPDATE`,
      [id]
    );

    if (!processoResult.rowCount) {
      throw new Error("Processo não encontrado.");
    }

    const processo = processoResult.rows[0];
    const total = Number(processo.valor_total ?? 0);
    const pagoAtual = Number(processo.valor_pago ?? 0);
    // The process row lock ensures that the ledger and cached balance are checked atomically.
    const ledger = await client.query(
      "SELECT COALESCE(SUM(valor),0)::numeric AS total FROM pagamentos WHERE processo_id=$1",
      [id]
    );
    const registrado = Number(ledger.rows[0]?.total ?? 0);
    if (!Number.isFinite(total) || !Number.isFinite(pagoAtual) ||
        !Number.isFinite(registrado) || registrado < 0 ||
        registrado > total + 0.005 || Math.abs(registrado - pagoAtual) > 0.005) {
      throw new Error("Saldo divergente dos pagamentos registrados. Reconcilie o pedido antes de receber novos valores.");
    }
    const saldo = Math.max(0, total - registrado);
    // The process row lock serializes retries before any file write or payment insert.
    if(solicitacaoId){
      const prior=(await client.query("SELECT id,solicitacao_hash,registrado_por FROM pagamentos WHERE processo_id=$1 AND solicitacao_id=$2",[id,solicitacaoId])).rows[0];
      if(prior){
        if(prior.registrado_por!==session.userId||prior.solicitacao_hash!==solicitacaoHash){
          await client.query("ROLLBACK");
          return Response.json({ok:false,erro:"Esta solicitação já foi usada com outros dados. Recarregue o pedido antes de continuar."},{status:409});
        }
        await client.query("COMMIT");
        return Response.json({ok:true,ja_registrado:true,pagamento_id:prior.id,valor_pago:pagoAtual,saldo,status_financeiro:calcularStatusFinanceiro(total,pagoAtual)});
      }
    }


    if (total <= 0) {
      throw new Error("O pedido precisa ter valor total antes de registrar pagamento.");
    }

    let valor = valorInformado;
    let parcelas: number | null = null;

    if (forma === "CARTAO") {
      valor = saldo;
      parcelas = parcelasInformadas;
    } else {
      if (!Number.isFinite(valor) || valor <= 0) {
        throw new Error("Informe o valor recebido via PIX.");
      }
      if (valor > saldo + 0.005) {
        throw new Error("O valor informado é maior que o saldo do pedido.");
      }
    }

    if (valor <= 0) {
      throw new Error("Este pedido já está quitado.");
    }

    const registrar=async(destino:string|null)=>{
    comprovantePath=destino;
    await client.query(
      `INSERT INTO pagamentos
        (processo_id, forma, valor, parcelas, comprovante_nome, comprovante_path, observacao, registrado_por, solicitacao_id, solicitacao_hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, forma, valor, parcelas, comprovanteNome, comprovantePath, observacao, session.userId,solicitacaoId,solicitacaoHash]
    );

    const novoPago = Math.min(total, pagoAtual + valor);
    const status = calcularStatusFinanceiro(total, novoPago);

    await client.query(
      `UPDATE processos
          SET forma_pagamento=$1,
              parcelas_cartao=$2,
              valor_pago=$3,
              status_financeiro=$4,
              atualizado_em=now()
        WHERE id=$5`,
      [forma, parcelas, novoPago, status, id]
    );

    await client.query("COMMIT");
    return {novoPago,status};
    };
    const {novoPago,status}=arquivo instanceof File&&arquivo.size>0
      ?await persistAttachment(path.join(UPLOAD_DIR,"comprovantes",id),arquivo,registrar)
      :await registrar(null);

    if(await falharRespostaFixture(id,session.userId,"PAGAMENTO").catch(()=>false))return Response.json({ok:false,erro:"Resposta POST fictícia UI54 incerta; recarregue sem repetir a operação."},{status:503});
    return Response.json({
      ok:true,
      valor_pago: novoPago,
      saldo: Math.max(0, total - novoPago),
      status_financeiro: status,
    });
  } catch (error:any) {
    await client.query("ROLLBACK");
    return Response.json({ ok:false, erro:error?.message ?? "Não foi possível registrar o pagamento." }, { status:400 });
  } finally {
    client.release();
  }
}

