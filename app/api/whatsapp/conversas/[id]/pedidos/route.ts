import {db} from '@/lib/db';
import {getSession} from '@/lib/auth';
import {ensureWhatsappInboxSchema} from '@/lib/ensure-whatsapp-inbox-schema';
import {ensureWhatsappOrderLinksSchema,listarPedidosConversa,selecionarPedidoConversa} from '@/lib/whatsapp-order-links';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function GET(_r:Request,ctx:{params:Promise<{id:string}>}){
 if(!await getSession())return Response.json({erro:'Não autorizado.'},{status:401});
 await ensureWhatsappInboxSchema();await ensureWhatsappOrderLinksSchema();
 const {id}=await ctx.params;if(!uuid.test(id))return Response.json({erro:'Conversa inválida.'},{status:400});
 return Response.json({pedidos:await listarPedidosConversa(db,id)});
}
export async function PUT(request:Request,ctx:{params:Promise<{id:string}>}){
 const session=await getSession();if(!session)return Response.json({erro:'Não autorizado.'},{status:401});
 const {id}=await ctx.params,b=await request.json().catch(()=>null);
 if(!uuid.test(id)||!uuid.test(b?.processo_id||'')||!Object.prototype.hasOwnProperty.call(b||{},'processo_anterior_id')||(b.processo_anterior_id&&!uuid.test(b.processo_anterior_id)))return Response.json({erro:'Pedido inválido.'},{status:400});
 await ensureWhatsappInboxSchema();await ensureWhatsappOrderLinksSchema();
 const c=await db.connect();try{
  await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['fluxo-publicado:'+id]);
  await c.query('SELECT id FROM processos WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[[b.processo_id,b.processo_anterior_id].filter(Boolean)]);
  await selecionarPedidoConversa(c,id,b.processo_id,session.userId,b.processo_anterior_id||null);
  await c.query('COMMIT');return Response.json({ok:true});
 }catch(e:any){await c.query('ROLLBACK');return Response.json({erro:e.message||'Não foi possível selecionar o pedido.'},{status:409});}
 finally{c.release();}
}
