import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappInboxSchema } from "@/lib/ensure-whatsapp-inbox-schema";

async function atualizarUltimaMensagem(threadId:string){
  const r=await db.query(`
    SELECT texto,tipo,criado_em
    FROM whatsapp_thread_mensagens
    WHERE thread_id=$1 AND excluido_em IS NULL
    ORDER BY criado_em DESC,id DESC
    LIMIT 1
  `,[threadId]);
  const ultima=r.rows[0]??null;
  const preview=ultima?(ultima.texto||("["+String(ultima.tipo||"TEXT")+"]")):null;
  await db.query(`
    UPDATE whatsapp_threads
       SET ultima_mensagem=$1,
           ultima_mensagem_em=COALESCE($2,ultima_mensagem_em),
           atualizado_em=now()
     WHERE id=$3
  `,[preview,ultima?.criado_em??null,threadId]);
}

export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
  if(!await getSession())return Response.json({ok:false},{status:401});
  await ensureWhatsappInboxSchema();
  const {id}=await context.params;
  const current=(await db.query(`SELECT m.* FROM whatsapp_thread_mensagens m JOIN whatsapp_threads t ON t.id=m.thread_id
    WHERE m.id=$1 AND m.excluido_em IS NULL AND t.ativo=true`,[id])).rows[0];
  if(!current)return Response.json({ok:false,erro:'Mensagem não encontrada.'},{status:404});
  const rows=(await db.query(`SELECT v.id,v.texto,v.tipo,v.origem,v.criado_em,p.nome AS autor
    FROM whatsapp_message_versions v LEFT JOIN vendedores p ON p.id=v.autor_id WHERE v.message_id=$1 ORDER BY v.id`,[id])).rows;
  const versoes=rows.length?rows:[
    {id:'original',texto:current.texto_original??current.texto,origem:'ORIGINAL',criado_em:current.criado_em,autor:null},
    ...(current.texto_original!==null&&current.texto_original!==current.texto?[{id:'atual',texto:current.texto,origem:'EDICAO_ANTERIOR',criado_em:current.editado_em,autor:null}]:[])
  ];
  return Response.json({ok:true,versoes},{headers:{'Cache-Control':'no-store'}});
}

export async function PATCH(request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappInboxSchema();

  const {id}=await context.params;
  const body=await request.json().catch(()=>({}));
  const texto=String(body.texto??"").trim();
  if(!texto)return Response.json({ok:false,erro:"Mensagem vazia."},{status:400});

  const atual=await db.query(`
    SELECT id,thread_id,direcao,tipo,texto,excluido_em
    FROM whatsapp_thread_mensagens WHERE id=$1 LIMIT 1
  `,[id]);
  if(!atual.rowCount)return Response.json({ok:false,erro:"Mensagem não encontrada."},{status:404});
  const m=atual.rows[0];
  if(m.direcao!=="SAIDA")return Response.json({ok:false,erro:"Somente mensagens enviadas podem ser editadas."},{status:400});
  if(m.excluido_em)return Response.json({ok:false,erro:"Mensagem já foi excluída."},{status:409});
  if(m.tipo!=="TEXT")return Response.json({ok:false,erro:"Somente mensagens de texto podem ser editadas."},{status:400});

  await db.query(`
    UPDATE whatsapp_thread_mensagens
       SET texto_original=COALESCE(texto_original,texto),
           texto=$1,
           editado_em=now(),
           editado_por=$2,
           raw_json=COALESCE(raw_json,'{}'::jsonb)||jsonb_build_object('editado_no_sistema',true)
     WHERE id=$3
  `,[texto,session.userId,id]);

  await atualizarUltimaMensagem(m.thread_id);
  return Response.json({ok:true});
}

export async function DELETE(_request:Request,context:{params:Promise<{id:string}>}){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappInboxSchema();

  const {id}=await context.params;
  const atual=await db.query(`
    SELECT id,thread_id,direcao,excluido_em
    FROM whatsapp_thread_mensagens WHERE id=$1 LIMIT 1
  `,[id]);
  if(!atual.rowCount)return Response.json({ok:false,erro:"Mensagem não encontrada."},{status:404});
  const m=atual.rows[0];
  if(m.direcao!=="SAIDA")return Response.json({ok:false,erro:"Somente mensagens enviadas podem ser excluídas."},{status:400});
  if(m.excluido_em)return Response.json({ok:true});

  await db.query(`
    UPDATE whatsapp_thread_mensagens
       SET excluido_em=now(),
           excluido_por=$1,
           raw_json=COALESCE(raw_json,'{}'::jsonb)||jsonb_build_object('excluido_no_sistema',true)
     WHERE id=$2
  `,[session.userId,id]);

  await atualizarUltimaMensagem(m.thread_id);
  return Response.json({ok:true});
}

