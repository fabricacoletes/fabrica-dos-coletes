import {db} from "@/lib/db";
import {ensureWhatsappInboxSchema} from "@/lib/ensure-whatsapp-inbox-schema";
import {ensureStorageSchema,readStoredFile,writeStoredFile,storageConfigured,managedPath} from "@/lib/private-file-storage";
import {obterConteudoMidiaWhatsapp} from "@/lib/meta-whatsapp-media";
import {createHash} from "node:crypto";
import {mkdir,statfs} from "node:fs/promises";
import path from "node:path";

const root=()=>process.env.UPLOAD_DIR||process.env.UPLOADS_DIR||"/data/uploads";
const mediaTypes=['IMAGE','AUDIO','VIDEO','DOCUMENT','STICKER'];
const causasPreservacao:Record<string,string>={
 CONFIGURACAO_META:'Configuração de acesso à Meta',ACESSO_META:'Acesso à mídia recusado pela Meta',
 LIMITE_META:'Limite temporário de consultas da Meta',ORIGEM_INDISPONIVEL:'Mídia original indisponível na consulta',
 DOWNLOAD_INDISPONIVEL:'Download da mídia indisponível',REDE_TIMEOUT:'Falha de conexão ou tempo excedido',
 ORIGEM_AUSENTE:'Sem arquivo ou identificador original',PDF_INVALIDO:'PDF original inválido',
 GRAVACAO:'Falha ao salvar a cópia',INTEGRIDADE:'Falha ao conferir a cópia',REGISTRO:'Falha ao registrar a preservação',
 LEITURA_ORIGINAL:'Falha ao ler a mídia original',NAO_CLASSIFICADA:'Aguardando classificação na próxima tentativa'
};


export async function preservarMidiasWhatsapp(limit=20,messageId?:string){
 await ensureWhatsappInboxSchema();
 await ensureStorageSchema();
 // This also recovers messages inserted by any sender, independently of AI.
 await db.query(`INSERT INTO whatsapp_media_preservation(message_id)
  SELECT m.id FROM whatsapp_thread_mensagens m JOIN whatsapp_threads t ON t.id=m.thread_id
  WHERE m.tipo=ANY($1::text[]) AND m.excluido_em IS NULL AND t.ativo=true
   AND ($2::uuid IS NULL OR m.id=$2) AND NOT EXISTS(SELECT 1 FROM whatsapp_media_preservation q WHERE q.message_id=m.id)
  ORDER BY m.criado_em DESC LIMIT 500 ON CONFLICT DO NOTHING`,[mediaTypes,messageId||null]);
 const client=await db.connect();let locked=false;
 let saved=0,failed=0;const started=Date.now();
 try{
  locked=Boolean((await client.query('SELECT pg_try_advisory_lock(19051111) AS locked')).rows[0].locked);
  if(!locked)return {busy:true,saved,failed};
  const rows=(await client.query(`SELECT m.*,q.tentativas FROM whatsapp_media_preservation q
   JOIN whatsapp_thread_mensagens m ON m.id=q.message_id JOIN whatsapp_threads t ON t.id=m.thread_id
   WHERE q.estado<>'SALVO' AND q.proxima_tentativa<=now() AND m.excluido_em IS NULL AND t.ativo=true
    AND ($1::uuid IS NULL OR m.id=$1) ORDER BY q.proxima_tentativa LIMIT $2`,[messageId||null,Math.min(50,Math.max(1,limit))])).rows;
  for(const m of rows){
   if(Date.now()-started>40000)break;
   let etapa='LEITURA_ORIGINAL';
   try{
    let bytes:Buffer|undefined;let mime=m.mime_type;let file=m.media_path;
    if(file){try{bytes=await readStoredFile(file);}catch{/* Retry the original provider below. */}}
    if(!bytes&&m.raw_json?.pdf_base64){etapa='PDF_INVALIDO';bytes=Buffer.from(m.raw_json.pdf_base64,'base64');mime='application/pdf';
     if(bytes.subarray(0,5).toString()!=='%PDF-')throw Error('PDF original inválido');}
    if(!bytes){
     const raw=m.raw_json||{};
     const mediaId=m.media_id||raw.media_id||raw[String(m.tipo).toLowerCase()]?.id;
     etapa='ORIGEM_AUSENTE';
     if(!mediaId)throw Error('Sem arquivo original nem identificador de mídia; exige conferência');
     etapa='ORIGEM_INDISPONIVEL';
     const remote=await obterConteudoMidiaWhatsapp(mediaId);bytes=remote.bytes;mime=remote.mimeType;
    }
    if(!file||!managedPath(file)){
     const extension=String(mime||'').includes('pdf')?'.pdf':String(mime||'').includes('jpeg')?'.jpg':String(mime||'').includes('png')?'.png':String(mime||'').includes('webp')?'.webp':String(mime||'').includes('ogg')?'.ogg':String(mime||'').includes('mp4')?'.mp4':'.bin';
     file=path.join(root(),'whatsapp','preservado-'+m.id+extension);
    }
    etapa='GRAVACAO';
    await mkdir(path.dirname(file),{recursive:true});
    await writeStoredFile(file,bytes);
    const hash=createHash('sha256').update(bytes).digest('hex');
    etapa='INTEGRIDADE';
    const check=await readStoredFile(file);
    if(createHash('sha256').update(check).digest('hex')!==hash)throw Error('Falha de integridade da cópia');
    etapa='REGISTRO';
    const durable=storageConfigured()&&(await db.query('SELECT 1 FROM storage_files WHERE local_path=$1 AND sha256=$2',[file,hash])).rowCount;
    // Recheck deletion: a concurrent user deletion must never be undone.
    await db.query(`UPDATE whatsapp_thread_mensagens SET media_path=$1,mime_type=COALESCE(mime_type,$2)
     WHERE id=$3 AND excluido_em IS NULL`,[file,mime,m.id]);
    await db.query(`UPDATE whatsapp_media_preservation SET estado=$1,bytes=$2,sha256=$3,
     verificado_em=now(),tentativas=tentativas+1,erro=NULL,proxima_tentativa=now()+interval '10 minutes',atualizado_em=now() WHERE message_id=$4`,
     [durable?'SALVO':'LOCAL',bytes.length,hash,m.id]);
    if(!durable)console.warn('[whatsapp-preservation] cópia local preservada; armazenamento remoto pendente');
    saved++;
   }catch(error:any){
    failed++;
    const codigo=Object.hasOwn(causasPreservacao,error?.mediaFailure)?String(error.mediaFailure):etapa;
    // Do not store provider errors: they may contain temporary authenticated URLs.
    const hours=Math.min(24,Math.pow(2,Math.min(Number(m.tentativas),5))/6);
    await db.query(`UPDATE whatsapp_media_preservation SET estado='FALHA',tentativas=tentativas+1,
     erro=$3,proxima_tentativa=now()+$1*interval '1 hour',atualizado_em=now() WHERE message_id=$2`,[hours,m.id,'['+codigo+'] Nova tentativa agendada.']);
   }
  }
  if(failed)console.warn('[whatsapp-preservation] anexos pendentes de recuperação:',failed);
  return {busy:false,saved,failed};
 }finally{try{if(locked)await client.query('SELECT pg_advisory_unlock(19051111)');}finally{client.release();}}
}

export async function diagnosticoPreservacaoWhatsapp(){
 await ensureWhatsappInboxSchema();await ensureStorageSchema();
 const history=(await db.query(`SELECT count(*)::int AS mensagens,min(criado_em) AS primeira_mensagem,
  max(criado_em) AS ultima_mensagem,count(*) FILTER(WHERE excluido_em IS NOT NULL)::int AS excluidas
  FROM whatsapp_thread_mensagens`)).rows[0];
 const media=(await db.query(`SELECT count(*)::int AS total,
  count(*) FILTER(WHERE q.estado='SALVO')::int AS salvos,
  count(*) FILTER(WHERE q.estado='LOCAL')::int AS locais,
  count(*) FILTER(WHERE q.estado='FALHA')::int AS falhas,
  count(*) FILTER(WHERE q.message_id IS NULL OR q.estado='PENDENTE')::int AS pendentes,
  count(*) FILTER(WHERE q.estado<>'SALVO' AND q.proxima_tentativa<=now())::int AS verificacoes_disponiveis,
  min(q.proxima_tentativa) FILTER(WHERE q.estado<>'SALVO') AS proxima_tentativa,
  count(*) FILTER(WHERE q.estado='FALHA' AND NULLIF(m.media_path,'') IS NULL
   AND COALESCE(NULLIF(m.media_id,''),NULLIF(m.raw_json->>'media_id',''),NULLIF(m.raw_json->lower(m.tipo)->>'id','')) IS NULL
   AND NULLIF(m.raw_json->>'pdf_base64','') IS NULL)::int AS falhas_sem_origem_vinculada,
  min(q.verificado_em) AS primeira_verificacao,max(q.verificado_em) AS ultima_verificacao
  FROM whatsapp_thread_mensagens m JOIN whatsapp_threads t ON t.id=m.thread_id
  LEFT JOIN whatsapp_media_preservation q ON q.message_id=m.id
  WHERE m.tipo=ANY($1::text[]) AND m.excluido_em IS NULL AND t.ativo=true`,[mediaTypes])).rows[0];
 const causas=(await db.query(`SELECT split_part(split_part(COALESCE(q.erro,''),']',1),'[',2) AS codigo,count(*)::int AS quantidade
  FROM whatsapp_media_preservation q JOIN whatsapp_thread_mensagens m ON m.id=q.message_id
  JOIN whatsapp_threads t ON t.id=m.thread_id
  WHERE q.estado='FALHA' AND m.tipo=ANY($1::text[]) AND m.excluido_em IS NULL AND t.ativo=true
  GROUP BY 1`,[mediaTypes])).rows;
 const grupos=new Map<string,number>();
 for(const item of causas){const codigo=Object.hasOwn(causasPreservacao,item.codigo)?item.codigo:'NAO_CLASSIFICADA';grupos.set(codigo,(grupos.get(codigo)||0)+Number(item.quantidade));}
 const falhasPorCausa=[...grupos].map(([codigo,quantidade])=>({codigo,descricao:causasPreservacao[codigo],quantidade}));
 const versions=(await db.query('SELECT count(*)::int AS total FROM whatsapp_message_versions')).rows[0].total;
 let disk:{total:number;livre:number;usadoPercentual:number}|null=null;
 try{const s=await statfs(root());disk={total:s.blocks*s.bsize,livre:s.bavail*s.bsize,usadoPercentual:Math.round(100*(1-s.bavail/s.blocks))};}catch{}
 return {historico:history,midias:media,falhas_por_causa:falhasPorCausa,versoes:versions,armazenamentoRemoto:storageConfigured(),disco:disk,
  alertas:[...(!storageConfigured()?['Armazenamento remoto não configurado.']:[]),...(media.falhas?['Existem anexos ainda não recuperados.']:[]),...(disk&&disk.usadoPercentual>=80?['Volume com pelo menos 80% de uso.']:[])],
  observacao:'As datas descrevem os registros existentes no sistema. Não comprovam que todo o histórico do WhatsApp foi importado. Edições anteriores sem registro não podem ser reconstruídas.'};
}
