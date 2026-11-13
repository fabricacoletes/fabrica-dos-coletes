import {validarDataPagamento} from "@/lib/payment-date";
import {sincronizarAgendaReposicao} from "@/lib/replacement-payment-calendar";
import {cartao,formaPagamentoValida} from "@/lib/payment-methods";
import {ensurePaymentMethodsSchema} from "@/lib/ensure-payment-methods-schema";
import {randomUUID} from "crypto";
import {mkdir,unlink} from "fs/promises";
import {writeStoredFile} from "@/lib/private-file-storage";
import path from "path";
import type {ComprovanteValidado} from "@/lib/payment-receipt";
import { createHash } from "crypto";
import { calcularStatusFinanceiro } from "@/lib/financeiro";

type Queryable = { query: (sql:string, values?:any[])=>Promise<any> };
type PaymentPool = { connect:()=>Promise<Queryable & {release:()=>void}> };
type Actor = {userId:string};
type Operation = "EDITAR"|"EXCLUIR";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class PaymentManagementError extends Error {
  constructor(message:string, public status=400, public resultadoIncerto=false){super(message);}
}

function cents(value:unknown, positive=false){
  if(!["number","string"].includes(typeof value)||String(value).trim()==="")throw new PaymentManagementError("Informe um valor válido.");
  const n=Number(value), c=Math.round(n*100);
  if(!Number.isFinite(n)||!Number.isSafeInteger(c)||c<0||(positive&&c<1)||c>999999999999||Math.abs(n*100-c)>0.000001){
    throw new PaymentManagementError("Informe um valor positivo com até duas casas decimais.");
  }
  return c;
}

// All writers of pagamentos serialize on the process row. Audit and balances
// commit together; receipts and original request IDs remain recoverable in audit.
export async function managePayment(pool:PaymentPool, actor:Actor, processoId:string, pagamentoId:string, body:any, operation:Operation, comprovante?:ComprovanteValidado){
  if(!actor?.userId)throw new PaymentManagementError("Não autorizado.",401);
  if(!uuid.test(processoId)||!uuid.test(pagamentoId))throw new PaymentManagementError("Pedido ou pagamento inválido.");
  const requestId=typeof body?.solicitacao_id==="string"?body.solicitacao_id:"";
  const version=typeof body?.versao==="string"?body.versao:"";
  if(!uuid.test(requestId)||!/^\d+$/.test(version))throw new PaymentManagementError("Reabra o pagamento para atualizar os dados.",409);
  if(body?.conferido!==true)throw new PaymentManagementError("Confirme a conferência dos dados antes de continuar.");
  const reason=String(body?.motivo??"").trim();
  if(reason.length<3||reason.length>1000)throw new PaymentManagementError("Informe o motivo da alteração (3 a 1000 caracteres).");

  const input:any={operation,pagamentoId,version,reason};
  if(comprovante)input.comprovante={nome:comprovante.nome,hash:comprovante.hash};
  if(operation==="EDITAR"){
    if(body.data_pagamento!==undefined){try{input.data_pagamento=validarDataPagamento(body.data_pagamento);}catch(e:any){throw new PaymentManagementError(e.message);}}
    input.forma=String(body?.forma??"").toUpperCase();
    if(!formaPagamentoValida(input.forma))throw new PaymentManagementError("Forma de pagamento inválida.");
    input.centavos=cents(body?.valor,true);
    input.parcelas=input.forma==="CARTAO"?Number(body?.parcelas):input.forma==="CARTAO_DEBITO"?1:null;
    if(input.forma==="CARTAO"&&(!Number.isInteger(input.parcelas)||input.parcelas<1||input.parcelas>3))throw new PaymentManagementError("Cartão permite de 1 a 3 parcelas.");
    input.observacao=String(body?.observacao??"").trim()||null;
    if(input.observacao&&input.observacao.length>5000)throw new PaymentManagementError("A observação deve ter no máximo 5000 caracteres.");
  }
  const hash=createHash("sha256").update(JSON.stringify(input)).digest("hex");
  await ensurePaymentMethodsSchema();
  const client=await pool.connect();
  let commitStarted=false;
  let novoArquivo:string|null=null;
  try{
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '5s'");
    const proc=(await client.query(`SELECT id,valor_total,valor_pago,status_financeiro,forma_pagamento,parcelas_cartao,status
      FROM processos WHERE id=$1 AND fase='VENDA' AND ativo=true FOR UPDATE`,[processoId])).rows[0];
    if(!proc)throw new PaymentManagementError("Pedido não encontrado.",404);

    const prior=(await client.query(`SELECT usuario_id,dados_novos FROM processo_historico
      WHERE processo_id=$1 AND tipo_evento IN ('PAGAMENTO_EDITADO','PAGAMENTO_EXCLUIDO')
        AND dados_novos->>'solicitacao_id'=$2 LIMIT 1`,[processoId,requestId])).rows[0];
    if(prior){
      if(String(prior.usuario_id)!==String(actor.userId)||prior.dados_novos?.hash!==hash)throw new PaymentManagementError("Solicitação já utilizada com dados diferentes.",409);
      await client.query("ROLLBACK");
      return {ok:true,ja_registrado:true};
    }
    const payment=(await client.query("SELECT p.*,p.xmin::text AS versao FROM pagamentos p WHERE p.id=$1 AND p.processo_id=$2 FOR UPDATE",[pagamentoId,processoId])).rows[0];
    if(!payment)throw new PaymentManagementError("Pagamento não encontrado. Atualize o histórico.",404);
    if(String(payment.versao)!==version)throw new PaymentManagementError("Este pagamento foi alterado por outro usuário. Reabra o pagamento antes de salvar.",409);

    const total=cents(proc.valor_total), cached=cents(proc.valor_pago);
    const ledger=cents((await client.query("SELECT COALESCE(SUM(valor),0) AS total FROM pagamentos WHERE processo_id=$1",[processoId])).rows[0].total);
    if(ledger!==cached||ledger>total)throw new PaymentManagementError("O saldo do pedido diverge dos pagamentos. Confira o histórico antes de alterar.",409);
    const previous=cents(payment.valor,true);
    const next=operation==="EXCLUIR"?0:input.centavos;
    const paid=ledger-previous+next;
    if(paid<0||paid>total)throw new PaymentManagementError("O total dos pagamentos não pode superar o valor do pedido.");

    // A card settlement is a separate cash movement. Never silently rewrite it.
    const hasSettlements=(await client.query("SELECT to_regclass('repasses_cartao') AS tabela")).rows[0]?.tabela;
    if(hasSettlements){
      const repassed=cents((await client.query("SELECT COALESCE(SUM(COALESCE(valor_bruto,valor)),0) AS total FROM repasses_cartao WHERE processo_id=$1",[processoId])).rows[0].total);
      const cardBefore=cents((await client.query("SELECT COALESCE(SUM(valor),0) AS total FROM pagamentos WHERE processo_id=$1 AND forma IN ('CARTAO','CARTAO_DEBITO')",[processoId])).rows[0].total);
      const cardAfter=cardBefore-(cartao(payment.forma)?previous:0)+(operation==="EDITAR"&&cartao(input.forma)?next:0);
      if(repassed>cardAfter)throw new PaymentManagementError("Há repasses de cartão vinculados. Concilie os repasses antes de reduzir ou excluir este pagamento.",409);
    }

    if(comprovante&&operation==="EDITAR"){
      const dir=path.join(process.env.UPLOAD_DIR||process.env.UPLOADS_DIR||"/data/uploads","comprovantes",processoId);
      await mkdir(dir,{recursive:true});
      novoArquivo=path.join(dir,randomUUID()+comprovante.ext);
      await writeStoredFile(novoArquivo,comprovante.bytes);
      await client.query("UPDATE pagamentos SET comprovante_nome=$1,comprovante_path=$2 WHERE id=$3 AND processo_id=$4",[comprovante.nome,novoArquivo,pagamentoId,processoId]);
    }
    if(operation==="EXCLUIR"){
      await client.query("DELETE FROM pagamentos WHERE id=$1 AND processo_id=$2",[pagamentoId,processoId]);
    }else{
      await client.query("UPDATE pagamentos SET forma=$1,valor=$2,parcelas=$3,observacao=$4,criado_em=COALESCE($7::timestamptz,criado_em) WHERE id=$5 AND processo_id=$6",[input.forma,next/100,input.parcelas,input.observacao,pagamentoId,processoId,input.data_pagamento??null]);
    }
    const last=(await client.query("SELECT forma,parcelas FROM pagamentos WHERE processo_id=$1 ORDER BY criado_em DESC,id DESC LIMIT 1",[processoId])).rows[0];
    const status=calcularStatusFinanceiro(total/100,paid/100);
    await client.query("UPDATE processos SET valor_pago=$1,status_financeiro=$2,forma_pagamento=$3,parcelas_cartao=$4,atualizado_em=now() WHERE id=$5",[paid/100,status,last?.forma??null,last?.parcelas??null,processoId]);
    await client.query(`INSERT INTO processo_historico
      (processo_id,tipo_evento,descricao,usuario_id,dados_anteriores,dados_novos)
      VALUES ($1,$2,$3,$4,$5,$6)`,[
        processoId,operation==="EDITAR"?"PAGAMENTO_EDITADO":"PAGAMENTO_EXCLUIDO",
        (operation==="EDITAR"?"Pagamento editado: ":"Pagamento excluído: ")+reason,actor.userId,
        {pagamento:payment,processo:proc},
        {solicitacao_id:requestId,hash,motivo:reason,pagamento_id:pagamentoId,
          pagamento:operation==="EXCLUIR"?null:{...payment,criado_em:input.data_pagamento??payment.criado_em,forma:input.forma,valor:next/100,parcelas:input.parcelas,observacao:input.observacao,...(novoArquivo?{comprovante_nome:comprovante!.nome,comprovante_path:novoArquivo}:{})},
          valor_pago:paid/100,status_financeiro:status}
      ]);
    await sincronizarAgendaReposicao(client,processoId);
    commitStarted=true;
    await client.query("COMMIT");
    return {ok:true,valor_pago:paid/100,status_financeiro:status,saldo:(total-paid)/100};
  }catch(error:any){
    await client.query("ROLLBACK").catch(()=>{});
    if(!commitStarted&&novoArquivo)await unlink(novoArquivo).catch(()=>{});
    if(commitStarted)throw new PaymentManagementError("Não foi possível confirmar o resultado. Consulte novamente com a mesma solicitação para evitar duplicidade.",503,true);
    if(error instanceof PaymentManagementError)throw error;
    if(error?.code==="55P03"||error?.code==="40P01")throw new PaymentManagementError("O pedido está sendo atualizado. Tente novamente.",409);
    throw new PaymentManagementError("Não foi possível alterar o pagamento. Nenhuma alteração foi confirmada.",500);
  }finally{client.release();}
}
