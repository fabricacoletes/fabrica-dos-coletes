import {formaPagamentoValida} from "@/lib/payment-methods";
import {quoteTotal} from "@/lib/quote-total";
import type { PoolClient } from "pg";
import { calcularStatusFinanceiro } from "@/lib/financeiro";
import { sincronizarEtapaPedido } from "@/lib/order-stage-sync";
import { aplicarEtiquetaReposicaoPedido } from "@/lib/order-reposicao-label";

// O chamador controla a transação. A conversão manual não confirma recebimentos.
export async function converterOrcamento(client:PoolClient,id:string,usuarioId:string,formaPagamento:string,parcelas:number,reposicao:boolean){
    const atual = await client.query(
      "SELECT fase, status, numero, valor_total, valor_pago, (to_jsonb(processos)->>'desconto_total') AS desconto_total, prazo_dias_uteis FROM processos WHERE id=$1 AND ativo=true FOR UPDATE",
      [id]
    );

    if (!atual.rowCount) throw new Error("Orçamento não encontrado.");
    if (atual.rows[0].fase !== "ORCAMENTO") throw new Error("Este orçamento já foi convertido.");
    if (atual.rows[0].status === "CANCELADA") throw new Error("Orçamento cancelado não pode ser convertido.");

    const valorTotal=Number(atual.rows[0].valor_total??0);
    if(Number(atual.rows[0].desconto_total||0)>0){
      const sum=await client.query("SELECT COALESCE(SUM(subtotal),0)::numeric AS total FROM processo_itens WHERE processo_id=$1",[id]);
      const totals=quoteTotal(valorTotal,sum.rows[0].total,atual.rows[0].desconto_total);
      if(totals.legado)throw new Error("Abra a edição e salve o orçamento para aplicar o desconto geral antes de aprovar.");
    }
    const recebimentos=await client.query("SELECT COALESCE(SUM(valor),0)::numeric AS total FROM pagamentos WHERE processo_id=$1",[id]);
    const totalRecebido=Number(recebimentos.rows[0]?.total??0);
    if(!Number.isFinite(valorTotal)||valorTotal<=0){
      throw new Error("O orçamento precisa ter valor total positivo antes da conversão.");
    }
    if(!Number.isFinite(totalRecebido)||totalRecebido<0||totalRecebido>valorTotal+0.005){
      throw new Error("Pagamentos do orçamento divergentes do valor total. Revise antes da conversão.");
    }
    if(!formaPagamentoValida(formaPagamento)||
       (formaPagamento==="CARTAO"&&(!Number.isInteger(parcelas)||parcelas<1||parcelas>3))){
      throw new Error("Forma de pagamento ou parcelamento inválido para conversão.");
    }
    const pagoArmazenado=Number(atual.rows[0].valor_pago??0);
    if(!Number.isFinite(pagoArmazenado)||Math.abs(pagoArmazenado-totalRecebido)>0.005){
      throw new Error("Saldo do orçamento diverge dos pagamentos registrados. Reconcilie antes de converter.");
    }
    const fechamento = new Date();
    const statusInicial=reposicao?"DIGITACAO":"LAYOUT_APROVACAO";

    await client.query(
      `UPDATE processos
          SET fase='VENDA',
              status=$8,
              data_fechamento=$1,
              data_prevista_entrega=NULL,
              forma_pagamento=$2,
              parcelas_cartao=$3,
              reposicao=$4,
              valor_pago=$5,
              status_financeiro=$6,
              atualizado_em=now()
        WHERE id=$7`,
      [
        fechamento,
        formaPagamento,
        formaPagamento === "CARTAO" ? parcelas : formaPagamento === "CARTAO_DEBITO" ? 1 : null,
        reposicao,
        totalRecebido,
        calcularStatusFinanceiro(valorTotal,totalRecebido),
        id,
        statusInicial,
      ]
    );

    await client.query(
      `INSERT INTO processo_historico
        (processo_id, tipo_evento, descricao, usuario_id, dados_anteriores, dados_novos)
       VALUES ($1,'CONVERSAO','Orçamento aprovado e convertido em venda',$2,$3,$4)`,
      [
        id,
        usuarioId,
        { fase:"ORCAMENTO" },
        { fase:"VENDA", status:statusInicial, forma_pagamento:formaPagamento, reposicao },
      ]
    );

    // Replacement orders begin in typing; ordinary orders begin in layout.
    await sincronizarEtapaPedido(client,id,{iniciarEtapa:true});
    await aplicarEtiquetaReposicaoPedido(client,id);
    return {ok:true,numero:atual.rows[0].numero};
}



