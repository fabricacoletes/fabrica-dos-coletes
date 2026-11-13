import {validarDataPagamento} from "@/lib/payment-date";
import {sincronizarAgendaReposicao} from "@/lib/replacement-payment-calendar";
import {formaPagamentoValida} from "@/lib/payment-methods";
import {ensurePaymentMethodsSchema} from "@/lib/ensure-payment-methods-schema";
import {validarComprovante, type ComprovanteValidado} from "@/lib/payment-receipt";
import {ensurePaymentIdempotencySchema,paymentRequestHash} from "@/lib/payment-idempotency";
export const runtime = "nodejs";

import { randomUUID } from "crypto";
import { mkdir, unlink } from "fs/promises";
import {writeStoredFile} from "@/lib/private-file-storage";
import path from "path";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { calcularStatusFinanceiro } from "@/lib/financeiro";

const UPLOAD_DIR = process.env.UPLOAD_DIR||process.env.UPLOADS_DIR||"/data/uploads";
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
      `SELECT p.id, p.xmin::text AS versao, p.forma, p.valor, p.parcelas, p.comprovante_nome,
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

  const row = processo.rows[0];
  const total = Number(row.valor_total ?? 0);
  const pago = pagamentos.rows.reduce((s:number,p:any)=>s+Number(p.valor||0),0);
  const status = calcularStatusFinanceiro(total,pago);

  // Consulta somente leitura: inconsistências devem ser resolvidas por escrita transacional.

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
  const form = await request.formData();

  let dataPagamento:string;
  try{dataPagamento=validarDataPagamento(form.get("data_pagamento"));}catch(e:any){return Response.json({ok:false,erro:e.message},{status:400});}
  const forma = String(form.get("forma") ?? "").toUpperCase();
  const valorInformado = Number(form.get("valor") ?? 0);
  const parcelasInformadas = Number(form.get("parcelas") ?? 1);
  const observacao = String(form.get("observacao") ?? "").trim() || null;
  const confirmadoManualmente = String(form.get("recebimento_conferido") ?? "") === "true";
  if (!confirmadoManualmente) return Response.json({ok:false,erro:"Confirme que o recebimento foi conferido manualmente antes de registrar."},{status:400});
  const arquivo = form.get("comprovante");
  const solicitacaoId=String(form.get("solicitacao_id")??"").trim()||null;
  if(solicitacaoId&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(solicitacaoId))return Response.json({ok:false,erro:"Identificador de solicitação inválido."},{status:400});
  if(!solicitacaoId)return Response.json({ok:false,erro:"Identificador único de solicitação obrigatório para registrar pagamentos."},{status:400});

  if (!formaPagamentoValida(forma)) {
    return Response.json({ ok:false, erro:"Forma de pagamento inválida." }, { status:400 });
  }

  if (forma === "CARTAO" && (!Number.isInteger(parcelasInformadas) || parcelasInformadas < 1 || parcelasInformadas > 3)) {
    return Response.json({ ok:false, erro:"Cartão de crédito permite de 1 a 3 parcelas." }, { status:400 });
  }

  if(forma==="PIX"){
    const centavos=Math.round(valorInformado*100);
    if(!Number.isFinite(valorInformado)||valorInformado<=0||!Number.isSafeInteger(centavos)||
       centavos<1||Math.abs(valorInformado*100-centavos)>0.0000001){
      return Response.json({ok:false,erro:"Informe valor PIX positivo com até duas casas decimais."},{status:400});
    }
  }

  try {
    await ensurePaymentIdempotencySchema();
    await ensurePaymentMethodsSchema();
  } catch {
    return Response.json({ok:false,erro:"Registro de pagamento indisponível: a migração de idempotência ainda não foi aplicada."},{status:503});
  }

  let comprovanteValidado:ComprovanteValidado|undefined;
  if(arquivo instanceof File&&arquivo.size>0){
    try{comprovanteValidado=await validarComprovante(arquivo);}
    catch(error:any){return Response.json({ok:false,erro:error.message},{status:400});}
  }

  let comprovanteNome: string | null = null;
  let comprovantePath: string | null = null;


  const solicitacaoHash=solicitacaoId?await paymentRequestHash(forma,valorInformado,parcelasInformadas,observacao,arquivo,dataPagamento):null;
  const client = await db.connect();
  let confirmacaoIniciada = false;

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
    // Deleted records are archived in the process audit. Keep their original
    // request IDs consumed so a delayed POST cannot recreate a removed payment.
    const removido=await client.query(`SELECT id FROM processo_historico
      WHERE processo_id=$1 AND tipo_evento='PAGAMENTO_EXCLUIDO'
        AND dados_anteriores->'pagamento'->>'solicitacao_id'=$2 LIMIT 1`,[id,solicitacaoId]);
    if(removido.rowCount)throw new Error("Esta solicitação pertence a um pagamento excluído. Atualize a página para iniciar outro lançamento.");
    const total = Number(processo.valor_total ?? 0);
    const pagoAtual = Number(processo.valor_pago ?? 0);
    const ledger = await client.query("SELECT COALESCE(SUM(valor),0)::numeric AS total FROM pagamentos WHERE processo_id=$1",[id]);
    const registrado = Number(ledger.rows[0]?.total ?? 0);
    if (!Number.isFinite(total) || !Number.isFinite(pagoAtual) || !Number.isFinite(registrado) ||
        registrado < 0 || registrado > total + 0.005) {
      throw new Error("Saldo divergente dos pagamentos registrados. Reconcilie o pedido antes de receber novo pagamento.");
    }
    const saldo = Math.max(0, total - registrado);
    if(solicitacaoId){
      const previous=(await client.query("SELECT id,solicitacao_hash,registrado_por FROM pagamentos WHERE processo_id=$1 AND solicitacao_id=$2",[id,solicitacaoId])).rows[0];
      if(previous){
        if(previous.registrado_por!==session.userId||previous.solicitacao_hash!==solicitacaoHash)throw new Error("Solicitação já utilizada com dados diferentes.");
        // Reenvio idempotente: não criar pagamento novo, mesmo se o saldo em cache divergir.
        // A divergência continua bloqueando qualquer NOVO recebimento.
        await client.query("COMMIT");
        return Response.json({ok:true,ja_registrado:true,pagamento_id:previous.id,valor_pago:registrado,saldo,status_financeiro:calcularStatusFinanceiro(total,registrado),reconciliacao_pendente:Math.abs(registrado-pagoAtual)>0.005});
      }
    }
    if(Math.abs(registrado-pagoAtual)>0.005){
      throw new Error("Saldo divergente dos pagamentos registrados. Reconcilie o pedido antes de receber novo pagamento.");
    }

    if (total <= 0) {
      throw new Error("O pedido precisa ter valor total antes de registrar pagamento.");
    }

    let valor = valorInformado;
    let parcelas: number | null = null;

    if (!Number.isFinite(valor) || valor <= 0 || !Number.isSafeInteger(Math.round(valor*100)) ||
        Math.abs(valor*100-Math.round(valor*100))>0.0000001) {
      throw new Error("Informe o valor efetivamente recebido, positivo e com até duas casas decimais.");
    }
    if (valor > saldo + 0.005) {
      throw new Error("O valor informado é maior que o saldo do pedido.");
    }
    if (forma === "CARTAO") {
      parcelas = parcelasInformadas;
    }else if(forma==="CARTAO_DEBITO"){parcelas=1;}

    if (valor <= 0) {
      throw new Error("Este pedido já está quitado.");
    }

  if (arquivo instanceof File && arquivo.size > 0) {
    const ext = comprovanteValidado!.ext;
    const dir = path.join(UPLOAD_DIR, "comprovantes", id);
    await mkdir(dir, { recursive:true });
    const nomeSalvo = randomUUID() + ext;
    const destino = path.join(dir, nomeSalvo);
    const bytes = comprovanteValidado!.bytes;
    await writeStoredFile(destino, bytes);

    comprovanteNome = arquivo.name;
    comprovantePath = destino;
  }


    await client.query(
      `INSERT INTO pagamentos
        (processo_id, forma, valor, parcelas, comprovante_nome, comprovante_path, observacao, registrado_por, solicitacao_id, solicitacao_hash, criado_em)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [id, forma, valor, parcelas, comprovanteNome, comprovantePath, observacao, session.userId, solicitacaoId, solicitacaoHash, dataPagamento]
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

    await client.query(`INSERT INTO processo_historico(processo_id,tipo_evento,descricao,usuario_id,dados_novos) VALUES($1,'PAGAMENTO_MANUAL','Pagamento conferido manualmente',$2,$3)`,[id,session.userId,{valor,forma,data_pagamento:dataPagamento}]);
    await sincronizarAgendaReposicao(client,id);
    confirmacaoIniciada = true;
    await client.query("COMMIT");

    return Response.json({
      ok:true,
      valor_pago: novoPago,
      saldo: Math.max(0, total - novoPago),
      status_financeiro: status,
    });
  } catch (error:any) {
    await client.query("ROLLBACK").catch(()=>{});
    if(!confirmacaoIniciada && comprovantePath) await unlink(comprovantePath).catch(()=>{});
    if(confirmacaoIniciada){
      return Response.json({ok:false,resultado_incerto:true,erro:"Não foi possível confirmar a resposta do banco. Consulte o histórico antes de reenviar; use o mesmo identificador de solicitação."},{status:503});
    }
    return Response.json({ ok:false, erro:error?.message ?? "Não foi possível registrar o pagamento." }, { status:400 });
  } finally {
    client.release();
  }
}

