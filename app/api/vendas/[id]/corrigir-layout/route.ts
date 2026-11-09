import {db} from '@/lib/db';
import {getSession} from '@/lib/auth';
import {ensureProcessLifecycleSchema} from '@/lib/ensure-process-lifecycle-schema';
import {corrigirProducaoIndevida} from '@/lib/correct-order-layout';
export async function POST(request:Request,context:{params:Promise<{id:string}>}){
 const session=await getSession();if(!session)return Response.json({erro:'Não autorizado.'},{status:401});
 const {id}=await context.params,body=await request.json().catch(()=>null);
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||!body)return Response.json({erro:'Dados inválidos.'},{status:400});
 await ensureProcessLifecycleSchema();
 const client=await db.connect();
 try{await client.query('BEGIN');const resultado=await corrigirProducaoIndevida(client,id,session.userId,body);await client.query('COMMIT');return Response.json(resultado);}
 catch(e:any){await client.query('ROLLBACK');return Response.json({erro:e.message||'Não foi possível corrigir o pedido.'},{status:409});}
 finally{client.release();}
}
