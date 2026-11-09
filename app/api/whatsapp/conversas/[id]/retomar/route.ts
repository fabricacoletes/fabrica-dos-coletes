import {db} from '@/lib/db';
import {getSession} from '@/lib/auth';
import {assumirParaEnvio,ensureWhatsappOwnershipSchema} from '@/lib/whatsapp-ownership';
import {CODIGO_JANELA_ENCERRADA,erroMensagemRetomada,listarModelosRetomada,enviarModeloRetomada} from '@/lib/whatsapp-reengagement';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function GET(request:Request,context:{params:Promise<{id:string}>}){
 if(!await getSession())return Response.json({erro:'Não autorizado.'},{status:401});
 const {id}=await context.params,mensagemId=new URL(request.url).searchParams.get('mensagem_id')||'';
 if(!uuid.test(id)||!uuid.test(mensagemId))return Response.json({erro:'Mensagem inválida.'},{status:400});
 const m=(await db.query(`SELECT m.meta_message_id,m.raw_json FROM whatsapp_thread_mensagens m JOIN whatsapp_threads t ON t.id=m.thread_id WHERE m.id=$1 AND m.thread_id=$2 AND m.direcao='SAIDA' AND m.status='FALHA' AND m.excluido_em IS NULL AND t.ativo=true`,[mensagemId,id])).rows[0];
 if(!m)return Response.json({codigo:null},{headers:{'Cache-Control':'no-store'}});
 const erro=await erroMensagemRetomada(db.query.bind(db),m);
 return Response.json({codigo:erro?.codigo||null},{headers:{'Cache-Control':'no-store'}});
}
export async function POST(request:Request,context:{params:Promise<{id:string}>}){
 const session=await getSession();if(!session)return Response.json({erro:'Não autorizado.'},{status:401});
 const {id}=await context.params,body=await request.json().catch(()=>({})),mensagemId=String(body.mensagem_id||'');
 if(!uuid.test(id)||!uuid.test(mensagemId))return Response.json({erro:'Mensagem inválida.'},{status:400});
 await ensureWhatsappOwnershipSchema();
 let tentativaIniciada=false;
 try{
   // Validar a falha antes de assumir a conversa ou enviar qualquer conteúdo.
   const source=(await db.query(`SELECT id,meta_message_id,raw_json,status FROM whatsapp_thread_mensagens WHERE id=$1 AND thread_id=$2 AND direcao='SAIDA' AND status='FALHA' AND excluido_em IS NULL`,[mensagemId,id])).rows[0];
   if(!source)return Response.json({erro:'A mensagem com falha não está mais disponível.'},{status:409});
   const erro=await erroMensagemRetomada(db.query.bind(db),source);
   if(Number(erro?.codigo)!==CODIGO_JANELA_ENCERRADA)return Response.json({erro:'Esta falha não é causada pelo prazo de 24 horas.'},{status:409});
   const {modelo}=await listarModelosRetomada();
   if(!modelo)return Response.json({erro:'Ainda não há um modelo de retomada aprovado pela Meta e configurado para este atendimento. Nenhuma mensagem foi enviada.',codigo:'MODELO_RETOMADA_INDISPONIVEL'},{status:409});
   await assumirParaEnvio(id,session.userId);
   const c=await db.connect();let thread:any;
   try{
     await c.query('BEGIN');
     thread=(await c.query(`SELECT t.wa_id,t.phone_number_id,t.responsavel_id,c.ativo AS cliente_ativo FROM whatsapp_threads t LEFT JOIN clientes c ON c.id=t.cliente_id WHERE t.id=$1 AND t.ativo=true FOR UPDATE OF t`,[id])).rows[0];
     if(!thread||thread.cliente_ativo===false||thread.responsavel_id!==session.userId)throw Error('Conversa indisponível ou em atendimento por outro vendedor.');
     const locked=(await c.query(`SELECT raw_json FROM whatsapp_thread_mensagens WHERE id=$1 AND thread_id=$2 AND status='FALHA' AND excluido_em IS NULL FOR UPDATE`,[mensagemId,id])).rows[0];
     if(!locked)throw Error('A mensagem com falha mudou. Atualize a conversa.');
     const estado=locked.raw_json?.retomada_atendimento;
     if(estado){await c.query('ROLLBACK');return Response.json({ok:estado.estado==='ENVIADA',ja_enviada:estado.estado==='ENVIADA',erro:estado.estado==='ENVIADA'?undefined:'Uma retomada já foi solicitada. Confira a conversa antes de tentar novamente.'},{status:estado.estado==='ENVIADA'?200:409});}
     const entrada=(await c.query(`SELECT max(criado_em) AS ultima FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND direcao='ENTRADA' AND excluido_em IS NULL`,[id])).rows[0]?.ultima;
     if(entrada&&Date.now()-new Date(entrada).getTime()<24*60*60*1000){await c.query('ROLLBACK');return Response.json({codigo:'JANELA_ABERTA',erro:'O cliente já respondeu. Você pode enviar sua mensagem normalmente.'},{status:409});}
     // Uma solicitação por conversa evita duplicatas de cliques e falhas simultâneas.
     const existente=(await c.query(`SELECT id FROM whatsapp_thread_mensagens WHERE thread_id=$1 AND (raw_json->>'origem'='RETOMADA_ATENDIMENTO' OR raw_json->'retomada_atendimento'->>'estado' IN ('SOLICITADA','INCERTO')) AND criado_em>COALESCE($2::timestamptz,now()-interval '24 hours') LIMIT 1`,[id,entrada||null])).rows[0];
     if(existente)throw Error('Já existe uma retomada solicitada para este atendimento. Aguarde a resposta do cliente.');
     await c.query(`UPDATE whatsapp_thread_mensagens SET raw_json=jsonb_set(COALESCE(raw_json,'{}'::jsonb),'{retomada_atendimento}',$2::jsonb) WHERE id=$1`,[mensagemId,JSON.stringify({estado:'SOLICITADA',em:new Date().toISOString(),usuario_id:session.userId})]);
     await c.query('COMMIT');tentativaIniciada=true;
   }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
   const enviado=await enviarModeloRetomada(thread.wa_id,thread.phone_number_id,modelo);
   const texto=String(modelo.components.find((c:any)=>c.type==='BODY')?.text||'');
   const client=await db.connect();
   try{await client.query('BEGIN');
     await client.query(`INSERT INTO whatsapp_thread_mensagens(thread_id,meta_message_id,direcao,tipo,texto,status,enviado_por,enviado_por_nome,raw_json) VALUES($1,$2,'SAIDA','TEXT',$3,'ENVIADA',$4,$5,$6)`,[id,enviado.messages[0].id,texto,session.userId,session.nome,{...enviado,origem:'RETOMADA_ATENDIMENTO',modelo:modelo.name,idioma:modelo.language,retomada_de:mensagemId}]);
     await client.query(`UPDATE whatsapp_thread_mensagens SET raw_json=jsonb_set(COALESCE(raw_json,'{}'::jsonb),'{retomada_atendimento}',$2::jsonb) WHERE id=$1`,[mensagemId,JSON.stringify({estado:'ENVIADA',meta_message_id:enviado.messages[0].id})]);
     await client.query(`UPDATE whatsapp_threads SET ultima_mensagem=$2,ultima_mensagem_em=now(),atualizado_em=now() WHERE id=$1`,[id,texto]);
     await client.query('COMMIT');
   }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
   return Response.json({ok:true,aguardando_resposta:true});
 }catch(e:any){
   if(tentativaIniciada){
     if(e.recusado)await db.query(`UPDATE whatsapp_thread_mensagens SET raw_json=COALESCE(raw_json,'{}'::jsonb)-'retomada_atendimento' WHERE id=$1`,[mensagemId]).catch(()=>{});
     else await db.query(`UPDATE whatsapp_thread_mensagens SET raw_json=jsonb_set(COALESCE(raw_json,'{}'::jsonb),'{retomada_atendimento}',COALESCE(raw_json->'retomada_atendimento','{}'::jsonb)||'{"estado":"INCERTO"}'::jsonb) WHERE id=$1`,[mensagemId]).catch(()=>{});
   }
   return Response.json({erro:tentativaIniciada&&!e.recusado?'Não foi possível confirmar a retomada. Confira a conversa antes de tentar novamente.':e.message||'Não foi possível retomar o atendimento.'},{status:e.status||409});
 }
}
