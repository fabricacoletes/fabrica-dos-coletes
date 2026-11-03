import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { repararEventosPedidos } from "@/lib/calendar-order-repair";

export async function POST(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const client=await db.connect();
  try{
    await client.query('BEGIN');
    const resultado=await repararEventosPedidos(client,session.userId);
    await client.query('COMMIT');
    return Response.json({ok:true,...resultado});
  }catch(error:any){
    await client.query('ROLLBACK');
    console.error('Falha na sincronização do calendário',error);
    return Response.json({ok:false,erro:'Não foi possível sincronizar os eventos dos pedidos.'},{status:500});
  }finally{client.release();}
}
