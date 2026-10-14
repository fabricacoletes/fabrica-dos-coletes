export const runtime="nodejs";

import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { calcularStatusFinanceiro } from "@/lib/financeiro";
import { baixarMidiaWhatsapp } from "@/lib/meta-whatsapp-media";

export async function POST(
  request:Request,
  context:{params:Promise<{id:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  const {id}=await context.params;
  const body=await request.json().catch(()=>({}));
  const valor=Number(body?.valor??0);
  const forma=String(body?.forma??"PIX").toUpperCase();
  const parcelas=forma==="CARTAO"?Number(body?.parcelas):null;
  if(body?.recebimento_conferido!==true)return Response.json({ok:false,erro:"Confirme que o recebimento foi conferido manualmente antes de registrar."},{status:400});

  if(!Number.isFinite(valor)||valor<=0||!Number.isSafeInteger(Math.round(valor*100))||Math.abs(valor*100-Math.round(valor*100))>0.0000001){
    return Response.json({ok:false,erro:"Informe um valor de pagamento válido."},{status:400});
  }
  if(!["PIX","CARTAO"].includes(forma)){
    return Response.json({ok:false,erro:"Forma de pagamento inválida."},{status:400});
  }

  if(forma==="CARTAO"&&(!Number.isInteger(parcelas)||Number(parcelas)<1||Number(parcelas)>3)){
    return Response.json({ok:false,erro:"Cartão permite de 1 a 3 parcelas."},{status:400});
  }

  const msg=await db.query(`
    SELECT
      m.id,m.thread_id,m.direcao,m.tipo,m.media_id,m.media_path,m.mime_type,m.nome_arquivo,m.texto,
      t.processo_id,
      p.numero,p.fase,p.ativo,p.valor_total,p.valor_pago,p.status_financeiro
    FROM whatsapp_thread_mensagens m
    JOIN whatsapp_threads t ON t.id=m.thread_id
    LEFT JOIN processos p ON p.id=t.processo_id
    WHERE m.id=$1
      AND m.excluido_em IS NULL
    LIMIT 1
  `,[id]);

  if(!msg.rowCount)return Response.json({ok:false,erro:"Anexo não encontrado."},{status:404});
  const row=msg.rows[0];

  if(row.direcao!=="ENTRADA"||!["IMAGE","DOCUMENT"].includes(String(row.tipo||"").toUpperCase())){
    return Response.json({ok:false,erro:"Somente imagens ou documentos recebidos do cliente podem ser registrados como pagamento."},{status:400});
  }
  if(!row.processo_id){
    return Response.json({ok:false,erro:"Esta conversa ainda não possui uma venda vinculada."},{status:409});
  }
  if(!["ORCAMENTO","VENDA"].includes(String(row.fase||"").toUpperCase())||row.ativo===false){
    return Response.json({ok:false,erro:"O processo vinculado a esta conversa não está disponível para receber pagamento."},{status:409});
  }

  let arquivoPath=row.media_path as string|null;
  let mimeType=row.mime_type as string|null;
  let nomeArquivo=row.nome_arquivo as string|null;

  if(!arquivoPath&&row.media_id){
    try{
      const media=await baixarMidiaWhatsapp(row.media_id);
      arquivoPath=media.path;
      mimeType=mimeType||media.mimeType;
      nomeArquivo=nomeArquivo||media.filename;
      await db.query(`
        UPDATE whatsapp_thread_mensagens
           SET media_path=$1,
               mime_type=COALESCE(mime_type,$2),
               nome_arquivo=COALESCE(nome_arquivo,$3)
         WHERE id=$4
      `,[arquivoPath,media.mimeType,media.filename,id]);
    }catch(error:any){
      return Response.json({ok:false,erro:error?.message??"Não foi possível baixar o anexo do WhatsApp."},{status:502});
    }
  }

  if(!arquivoPath){
    return Response.json({ok:false,erro:"O anexo não está disponível para ser usado como comprovante."},{status:409});
  }

  const client=await db.connect();
  try{
    await client.query("BEGIN");

    // Serializa o uso da mesma mensagem mesmo entre processos diferentes.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1::text))",[id]);

    const proc=await client.query(`
      SELECT id,numero,fase,status,valor_total,valor_pago,status_financeiro,
             forma_pagamento,parcelas_cartao,reposicao
      FROM processos
      WHERE id=$1 AND fase IN ('ORCAMENTO','VENDA') AND ativo=true
      FOR UPDATE
    `,[row.processo_id]);
    if(!proc.rowCount)throw new Error("Orçamento ou venda vinculada não encontrada.");

    const p=proc.rows[0];
    const eraOrcamento=String(p.fase||"").toUpperCase()==="ORCAMENTO";

    if(eraOrcamento){
      await client.query(`
        UPDATE processos
           SET fase='VENDA',
               status='LAYOUT_APROVACAO',
               data_fechamento=now(),
               data_prevista_entrega=NULL,
               forma_pagamento=$1,
               parcelas_cartao=$3,
               valor_pago=0,
               status_financeiro='PENDENTE',
               atualizado_em=now()
         WHERE id=$2
      `,[forma,row.processo_id,parcelas]);

      await client.query(`
        INSERT INTO processo_historico
          (processo_id,tipo_evento,descricao,usuario_id,dados_anteriores,dados_novos)
        VALUES ($1,'CONVERSAO',$2,$3,$4,$5)
      `,[
        row.processo_id,
        'Orçamento convertido automaticamente em venda ao registrar pagamento pelo WhatsApp',
        session.userId,
        {fase:'ORCAMENTO'},
        {fase:'VENDA',status:'LAYOUT_APROVACAO',forma_pagamento:forma}
      ]);
    }

    const total=Number(p.valor_total??0);
    const pagoAtual=eraOrcamento?0:Number(p.valor_pago??0);
    const ledger=await client.query("SELECT COALESCE(SUM(valor),0)::numeric AS total FROM pagamentos WHERE processo_id=$1",[row.processo_id]);
    const registrado=Number(ledger.rows[0]?.total??0);
    if(!Number.isFinite(registrado)||Math.abs(registrado-pagoAtual)>0.005||registrado>total+0.005){
      throw new Error("Pagamentos divergentes. Reconcilie a venda antes de registrar outro recebimento.");
    }
    if(String(p.status||"").toUpperCase()==="CANCELADA"){
      throw new Error("Pedido cancelado não pode receber pagamentos.");
    }
    const saldo=Math.max(0,total-registrado);

    if(total<=0)throw new Error("A venda precisa ter valor total antes de registrar o pagamento.");
    if(saldo<=0.005)throw new Error("Esta venda já está quitada.");
    if(valor>saldo+0.005)throw new Error("O valor informado é maior que o saldo da venda.");

    // Uma mensagem recebida só pode financiar um lançamento.
    // A trava do processo serializa confirmações simultâneas.
    const duplicadoPorMensagem=await client.query(`
      SELECT id FROM processo_historico
      WHERE tipo_evento='PAGAMENTO_WHATSAPP_MANUAL'
        AND dados_novos->>'mensagem_id'=$1
      LIMIT 1
    `,[id]);
    if(duplicadoPorMensagem.rowCount){
      throw new Error("Esta mensagem já foi utilizada para registrar um pagamento.");
    }

    const duplicado=await client.query(`
      SELECT id,valor
      FROM pagamentos
      WHERE processo_id=$1
        AND comprovante_path=$2
      LIMIT 1
    `,[row.processo_id,arquivoPath]);
    if(duplicado.rowCount){
      await client.query("ROLLBACK");
      return Response.json({
        ok:false,
        erro:"Este anexo já foi registrado como pagamento nesta venda.",
        pagamento_id:duplicado.rows[0].id
      },{status:409});
    }

    const ins=await client.query(`
      INSERT INTO pagamentos
        (processo_id,forma,valor,parcelas,comprovante_nome,comprovante_path,observacao,registrado_por)
      VALUES ($1,$2,$3,$8,$4,$5,$6,$7)
      RETURNING id
    `,[
      row.processo_id,
      forma,
      valor,
      nomeArquivo||"comprovante-whatsapp",
      arquivoPath,
      "Pagamento registrado manualmente a partir de anexo recebido no WhatsApp.",
      session.userId,
      parcelas
    ]);

    const novoPago=Math.min(total,pagoAtual+valor);
    const status=calcularStatusFinanceiro(total,novoPago);

    await client.query(`
      UPDATE processos
         SET forma_pagamento=$1,
             valor_pago=$2,
             status_financeiro=$3,
             parcelas_cartao=$5,
             atualizado_em=now()
       WHERE id=$4
    `,[forma,novoPago,status,row.processo_id,parcelas]);

    await client.query(`
      INSERT INTO processo_historico
        (processo_id,tipo_evento,descricao,usuario_id,dados_novos)
      VALUES ($1,'PAGAMENTO_WHATSAPP_MANUAL',$2,$3,$4)
    `,[
      row.processo_id,
      "Pagamento registrado manualmente pelo WhatsApp",
      session.userId,
      {valor,forma,parcelas_cartao:parcelas,pagamento_id:ins.rows[0].id,mensagem_id:id,status_financeiro:status,conferido_manualmente_por:session.userId}
    ]);

    await client.query("COMMIT");

    return Response.json({
      ok:true,
      pagamento_id:ins.rows[0].id,
      processo_id:row.processo_id,
      numero:p.numero,
      valor,
      forma,
      parcelas_cartao:parcelas,
      valor_pago:novoPago,
      saldo:Math.max(0,total-novoPago),
      status_financeiro:status,
      convertido_em_venda:eraOrcamento
    });
  }catch(error:any){
    await client.query("ROLLBACK");
    return Response.json({ok:false,erro:error?.message??"Não foi possível registrar o pagamento."},{status:400});
  }finally{
    client.release();
  }
}
