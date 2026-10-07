import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";
import { garantirClienteWhatsapp, criarOuAtualizarOrcamentoWhatsapp } from "@/lib/whatsapp-customer-flow";
import { definirEtiquetaEtapaWhatsapp } from "@/lib/whatsapp-label-flow";

export async function POST(
  _request:Request,
  context:{params:Promise<{id:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  await ensureWhatsappInboxSchema();
  const {id}=await context.params;

  const threadResult=await db.query(`
    SELECT
      t.id,t.wa_id,t.nome,t.cliente_id,t.processo_id,t.dados_coletados,t.resumo_ia,
      p.numero AS processo_numero,p.fase AS processo_fase
    FROM whatsapp_threads t
    LEFT JOIN processos p ON p.id=t.processo_id AND p.ativo=true
    WHERE t.id=$1 AND t.ativo=true
    LIMIT 1
  `,[id]);

  if(!threadResult.rowCount){
    return Response.json({ok:false,erro:"Conversa não encontrada."},{status:404});
  }

  const thread=threadResult.rows[0];
  if(thread.processo_id&&thread.processo_numero){
    return Response.json({
      ok:true,
      existente:true,
      id:thread.processo_id,
      numero:thread.processo_numero,
      fase:thread.processo_fase
    });
  }

  const cliente=thread.cliente_id
    ?{id:thread.cliente_id}
    :await garantirClienteWhatsapp({
        waId:thread.wa_id,
        nome:thread.nome,
        threadId:thread.id
      });

  if(!cliente?.id){
    return Response.json({
      ok:false,
      erro:"Não foi possível identificar ou criar o cliente desta conversa."
    },{status:400});
  }

  const dados={
    ...(thread.dados_coletados&&typeof thread.dados_coletados==="object"?thread.dados_coletados:{}),
    nome_cliente:
      thread.dados_coletados?.nome_cliente||
      thread.dados_coletados?.nome||
      thread.nome||
      null
  };

  try{
    const orcamento=await criarOuAtualizarOrcamentoWhatsapp({
      threadId:thread.id,
      clienteId:cliente.id,
      solicitouOrcamento:true,
      solicitouReposicao:false,
      permitirItensIncompletos:true,
      dados,
      resumo:thread.resumo_ia||"Orçamento iniciado manualmente a partir da conversa do WhatsApp."
    });

    if(!orcamento?.id){
      return Response.json({
        ok:false,
        erro:"Não foi possível gerar o orçamento."
      },{status:400});
    }

    await db.query(`
      INSERT INTO processo_historico
        (processo_id,tipo_evento,descricao,usuario_id,dados_novos)
      VALUES
        ($1,'ORCAMENTO_WHATSAPP_MANUAL','Orçamento gerado manualmente a partir da conversa do WhatsApp',$2,$3)
    `,[
      orcamento.id,
      session.userId,
      {
        thread_id:thread.id,
        dados_coletados:dados,
        itens_incompletos:Boolean((orcamento as any).itensIncompletos)
      }
    ]).catch(()=>{});

    await definirEtiquetaEtapaWhatsapp(thread.id,"GERAR ORÇAMENTO");

    return Response.json({
      ok:true,
      id:orcamento.id,
      numero:orcamento.numero,
      fase:"ORCAMENTO",
      itens_incompletos:Boolean((orcamento as any).itensIncompletos)
    });
  }catch(error:any){
    return Response.json({
      ok:false,
      erro:error?.message??"Não foi possível gerar o orçamento."
    },{status:400});
  }
}
