import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
export const runtime="nodejs";
export async function POST(request:Request){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 const body=await request.json().catch(()=>({}));
 if(body?.confirmacao!=="DESLIGAR_IA_DE_TODAS_AS_CONVERSAS")
  return Response.json({ok:false,erro:"Confirmação obrigatória"},{status:400});
 const client=await db.connect();
 try{
  await client.query("BEGIN");
  const result=await client.query(`
    UPDATE whatsapp_threads SET modo_atendimento='AGUARDANDO',
      status_atendimento='AGUARDANDO_HUMANO',aguardando_humano=true,
      motivo_humano='Piloto supervisionado — IA desligada',atualizado_em=now()
    WHERE modo_atendimento IS DISTINCT FROM 'AGUARDANDO'
      OR status_atendimento IS DISTINCT FROM 'AGUARDANDO_HUMANO'
      OR aguardando_humano IS DISTINCT FROM true
  `);
  await client.query(`
    INSERT INTO whatsapp_etiquetas(nome,cor,ativo)
    VALUES ('ATENDIMENTO HUMANIZADO','#64748B',true)
    ON CONFLICT(nome) DO UPDATE SET ativo=true
  `);
  await client.query(`
    INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id)
    SELECT t.id,e.id FROM whatsapp_threads t CROSS JOIN whatsapp_etiquetas e
    WHERE t.ativo=true AND e.nome='ATENDIMENTO HUMANIZADO'
    ON CONFLICT DO NOTHING
  `);
  await client.query("COMMIT");
  return Response.json({ok:true,conversasAtualizadas:result.rowCount,limpezaExecutada:false});
 }catch(e:any){await client.query("ROLLBACK").catch(()=>{});return Response.json({ok:false,erro:String(e?.message||e)},{status:500});}
 finally{client.release();}
}
