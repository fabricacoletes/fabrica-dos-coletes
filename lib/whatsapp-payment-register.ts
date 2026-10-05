import { db } from "@/lib/db";
import { calcularStatusFinanceiro } from "@/lib/financeiro";
import { ensureWhatsappAutomationSchema } from "@/lib/ensure-whatsapp-automation-schema";

export async function registrarPagamentoWhatsappAutomatico(args:{
  processoId:string;
  conversaId?:string|null;
  mensagemId?:string|null;
  valor:number|null;
  confianca:number;
  nomeArquivo?:string|null;
  mimeType?:string|null;
  arquivoPath:string;
  legenda?:string|null;
  origem?:string|null;
}){
  await ensureWhatsappAutomationSchema();

  const valorLido=Number(args.valor??0);
  if(!Number.isFinite(valorLido)||valorLido<=0){
    return {ok:false,registrado:false,motivo:"Valor do comprovante não identificado."};
  }
  if(Number(args.confianca||0)<85){
    return {ok:false,registrado:false,motivo:"Confiança insuficiente para registrar pagamento automaticamente."};
  }

  const client=await db.connect();
  try{
    await client.query("BEGIN");

    const proc=await client.query(`
      SELECT id,numero,valor_total,valor_pago,status_financeiro,forma_pagamento,fase
      FROM processos
      WHERE id=$1 AND ativo=true
      FOR UPDATE
    `,[args.processoId]);
    if(!proc.rowCount)throw new Error("Processo não encontrado.");

    const p=proc.rows[0];
    const total=Number(p.valor_total??0);
    const pago=Number(p.valor_pago??0);
    const saldo=Math.max(0,total-pago);

    const totalPendente=total<=0;
    if(!totalPendente&&saldo<=0.005){
      await client.query("ROLLBACK");
      return {ok:true,registrado:false,jaQuitado:true,motivo:"Pedido já está quitado."};
    }
    if(!totalPendente&&valorLido>saldo+0.005){
      await client.query("ROLLBACK");
      return {ok:false,registrado:false,motivo:"Valor lido é maior que o saldo do pedido.",valorLido,saldo,numero:p.numero};
    }

    const duplicado=await client.query(`
      SELECT id,valor
      FROM pagamentos
      WHERE processo_id=$1
        AND comprovante_path=$2
      LIMIT 1
    `,[args.processoId,args.arquivoPath]);

    if(duplicado.rowCount){
      await client.query("COMMIT");
      return {ok:true,registrado:false,duplicado:true,pagamentoId:duplicado.rows[0].id};
    }

    const ins=await client.query(`
      INSERT INTO pagamentos
        (processo_id,forma,valor,parcelas,comprovante_nome,comprovante_path,observacao,registrado_por)
      VALUES ($1,'PIX',$2,NULL,$3,$4,$5,NULL)
      RETURNING id
    `,[
      args.processoId,
      valorLido,
      args.nomeArquivo||"comprovante-whatsapp",
      args.arquivoPath,
      totalPendente
        ?"Pagamento identificado automaticamente pelo WhatsApp. O pedido ainda está sem valor total; conferir orçamento."
        :"Pagamento identificado automaticamente a partir de comprovante recebido no WhatsApp."
    ]);

    const novoPago=totalPendente?(pago+valorLido):Math.min(total,pago+valorLido);
    const status=totalPendente?"PARCIAL":calcularStatusFinanceiro(total,novoPago);

    await client.query(`
      UPDATE processos
      SET forma_pagamento=COALESCE(forma_pagamento,'PIX'),
          valor_pago=$1,
          status_financeiro=$2,
          atualizado_em=now()
      WHERE id=$3
    `,[novoPago,status,args.processoId]);

    const existente=await client.query(`
      SELECT id FROM whatsapp_arquivos_classificados
      WHERE processo_id=$1 AND arquivo_path=$2 AND tipo='PAGAMENTO'
      ORDER BY criado_em DESC
      LIMIT 1
    `,[args.processoId,args.arquivoPath]);

    if(existente.rowCount){
      await client.query(`
        UPDATE whatsapp_arquivos_classificados
        SET pagamento_id=$1,
            anexado_automaticamente=true,
            confianca=$2,
            classificacao_origem=$3
        WHERE id=$4
      `,[ins.rows[0].id,args.confianca,args.origem||"IA_VISAO",existente.rows[0].id]);
    }else{
      await client.query(`
        INSERT INTO whatsapp_arquivos_classificados
          (conversa_id,mensagem_id,processo_id,pagamento_id,tipo,nome_arquivo,mime_type,
           arquivo_path,legenda,classificacao_origem,confianca,anexado_automaticamente)
        VALUES ($1,$2,$3,$4,'PAGAMENTO',$5,$6,$7,$8,$9,$10,true)
      `,[
        args.conversaId??null,args.mensagemId??null,args.processoId,ins.rows[0].id,
        args.nomeArquivo??null,args.mimeType??null,args.arquivoPath,args.legenda??null,
        args.origem||"IA_VISAO",args.confianca
      ]);
    }

    await client.query(`
      INSERT INTO processo_historico
        (processo_id,tipo_evento,descricao,dados_novos)
      VALUES ($1,'PAGAMENTO_WHATSAPP',$2,$3)
    `,[
      args.processoId,
      "Pagamento identificado automaticamente pelo WhatsApp",
      {valor:valorLido,status_financeiro:status,pagamento_id:ins.rows[0].id}
    ]).catch(()=>{});

    await client.query("COMMIT");
    return {
      ok:true,registrado:true,pagamentoId:ins.rows[0].id,numero:p.numero,
      valor:valorLido,valorPago:novoPago,statusFinanceiro:status,
      totalPendente,saldo:totalPendente?null:Math.max(0,total-novoPago)
    };
  }catch(error){
    await client.query("ROLLBACK");
    throw error;
  }finally{
    client.release();
  }
}
