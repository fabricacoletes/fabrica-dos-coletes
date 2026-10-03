import { db } from "@/lib/db";
import { classificarArquivoWhatsapp } from "@/lib/whatsapp-automation";
import { ensureWhatsappAutomationSchema } from "@/lib/ensure-whatsapp-automation-schema";

export async function registrarArquivoWhatsapp(args:{
  conversaId?:string|null;
  mensagemId?:string|null;
  processoId:string;
  pagamentoId?:string|null;
  nomeArquivo?:string|null;
  mimeType?:string|null;
  arquivoPath:string;
  legenda?:string|null;
}){
  await ensureWhatsappAutomationSchema();

  const classificacao=classificarArquivoWhatsapp({
    nomeArquivo:args.nomeArquivo,
    legenda:args.legenda,
    mimeType:args.mimeType
  });

  if(classificacao.tipo!=="PAGAMENTO"){
    return {
      id:null,
      ...classificacao,
      pagamentoId:null,
      anexadoAutomaticamente:false,
      armazenado:false
    };
  }

  const client=await db.connect();

  try{
    await client.query("BEGIN");

    let pagamentoId=args.pagamentoId??null;
    let anexadoAutomaticamente=false;

    if(classificacao.tipo==="PAGAMENTO" && !pagamentoId){
      const candidato=await client.query(`
        SELECT id
        FROM pagamentos
        WHERE processo_id=$1
          AND comprovante_path IS NULL
        ORDER BY criado_em DESC
        LIMIT 1
      `,[args.processoId]);

      pagamentoId=candidato.rows[0]?.id??null;
    }

    if(classificacao.tipo==="PAGAMENTO" && pagamentoId){
      const updated=await client.query(`
        UPDATE pagamentos
        SET comprovante_nome=COALESCE(comprovante_nome,$1),
            comprovante_path=COALESCE(comprovante_path,$2)
        WHERE id=$3 AND processo_id=$4
        RETURNING id
      `,[
        args.nomeArquivo??"comprovante-whatsapp",
        args.arquivoPath,
        pagamentoId,
        args.processoId
      ]);
      anexadoAutomaticamente=Boolean(updated.rowCount);
    }

    const inserted=await client.query(`
      INSERT INTO whatsapp_arquivos_classificados
        (conversa_id,mensagem_id,processo_id,pagamento_id,tipo,nome_arquivo,
         mime_type,arquivo_path,legenda,classificacao_origem,confianca,
         anexado_automaticamente)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'HEURISTICA',$10,$11)
      RETURNING id
    `,[
      args.conversaId??null,
      args.mensagemId??null,
      args.processoId,
      pagamentoId,
      classificacao.tipo,
      args.nomeArquivo??null,
      args.mimeType??null,
      args.arquivoPath,
      args.legenda??null,
      classificacao.confianca,
      anexadoAutomaticamente
    ]);

    await client.query("COMMIT");

    return {
      id:inserted.rows[0].id,
      ...classificacao,
      pagamentoId,
      anexadoAutomaticamente,
      armazenado:true
    };
  }catch(error){
    await client.query("ROLLBACK");
    throw error;
  }finally{
    client.release();
  }
}
