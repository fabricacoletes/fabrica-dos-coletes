import {falharRespostaFixture} from "@/lib/homologacao-response-fault";
export const runtime="nodejs";

import path from "path";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import {validateAttachment,persistAttachment} from "@/lib/process-attachment";

const UPLOAD_DIR=process.env.UPLOAD_DIR||"/data/uploads";
async function ensureTable(){
  await db.query(`
    CREATE TABLE IF NOT EXISTS processo_anexos (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      processo_id UUID NOT NULL REFERENCES processos(id) ON DELETE CASCADE,
      nome_arquivo TEXT NOT NULL,
      mime_type TEXT,
      arquivo_path TEXT NOT NULL,
      categoria TEXT NOT NULL DEFAULT 'OUTRO',
      observacao TEXT,
      enviado_por UUID REFERENCES vendedores(id) ON DELETE SET NULL,
      criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_processo_anexos_processo
      ON processo_anexos(processo_id,criado_em DESC);
  `);
}

export async function GET(
  _request:Request,
  context:{params:Promise<{id:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureTable();
  const {id}=await context.params;
  const r=await db.query(`
    SELECT a.id,a.nome_arquivo,a.mime_type,a.categoria,a.observacao,a.criado_em,
           v.nome AS enviado_por_nome
    FROM processo_anexos a
    LEFT JOIN vendedores v ON v.id=a.enviado_por
    WHERE a.processo_id=$1
    ORDER BY a.criado_em DESC
  `,[id]);
  return Response.json({ok:true,arquivos:r.rows});
}

export async function POST(
  request:Request,
  context:{params:Promise<{id:string}>}
){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});

  const {id}=await context.params;
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))return Response.json({ok:false,erro:"Identificador de processo inválido."},{status:400});
  let form:FormData;
  try{form=await request.formData();}catch{return Response.json({ok:false,erro:"Formulário de arquivo inválido."},{status:400});}
  const arquivo=form.get("arquivo");
  const categoria=String(form.get("categoria")||"OUTRO").trim().toUpperCase();
  const observacao=String(form.get("observacao")||"").trim()||null;
  if(!(arquivo instanceof File))return Response.json({ok:false,erro:"Selecione um arquivo."},{status:400});
  const erro=validateAttachment(arquivo,categoria);
  if(erro)return Response.json({ok:false,erro},{status:400});
  try{
   await ensureTable();
   const existe=await db.query("SELECT id FROM processos WHERE id=$1 AND ativo=true LIMIT 1",[id]);
   if(!existe.rowCount)return Response.json({ok:false,erro:"Processo não encontrado."},{status:404});
   const r=await persistAttachment(path.join(UPLOAD_DIR,"processos",id),arquivo,async destino=>db.query(`
    INSERT INTO processo_anexos
     (processo_id,nome_arquivo,mime_type,arquivo_path,categoria,observacao,enviado_por)
    VALUES ($1,$2,$3,$4,$5,$6,$7)
    RETURNING id,nome_arquivo,mime_type,categoria,observacao,criado_em
   `,[id,arquivo.name,arquivo.type,destino,categoria,observacao,session.userId]));
    if(await falharRespostaFixture(id,session.userId,"ANEXO").catch(()=>false))return Response.json({ok:false,erro:"Resposta POST fictícia UI54 incerta; recarregue sem repetir a operação."},{status:503});
   return Response.json({ok:true,arquivo:r.rows[0]},{status:201});
  }catch(error){
   console.error("Falha ao anexar arquivo",error);
   return Response.json({ok:false,erro:"Não foi possível anexar o arquivo. Tente novamente."},{status:500});
  }
}
