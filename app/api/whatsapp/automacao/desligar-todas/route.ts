import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 const r=await db.query(`SELECT count(*)::int AS total,
 count(*) FILTER(WHERE modo_atendimento='IA' AND aguardando_humano=false AND status_atendimento IS DISTINCT FROM 'AGUARDANDO_HUMANO')::int AS ligadas
 FROM whatsapp_threads WHERE ativo=true`);
 const total=Number(r.rows[0]?.total||0),ligadas=Number(r.rows[0]?.ligadas||0);
 return Response.json({ok:true,total,ligadas,desligadas:total-ligadas,todasLigadas:total>0&&total===ligadas},{headers:{"Cache-Control":"no-store"}});
}

export async function POST(request:Request){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 const body=await request.json().catch(()=>({}));
 const ligar=body?.confirmacao==="LIGAR_IA_EM_TODAS_AS_CONVERSAS";
 const desligar=body?.confirmacao==="DESLIGAR_IA_DE_TODAS_AS_CONVERSAS";
 if(!ligar&&!desligar)return Response.json({ok:false,erro:"Confirmação obrigatória"},{status:400});
 const client=await db.connect();
 try{
  await client.query("BEGIN");
  const result=await client.query(ligar?`
    UPDATE whatsapp_threads SET modo_atendimento='IA',
      status_atendimento='ABERTO',aguardando_humano=false,
      motivo_humano=NULL,atualizado_em=now()
    WHERE ativo=true AND (modo_atendimento IS DISTINCT FROM 'IA'
      OR status_atendimento IS DISTINCT FROM 'ABERTO'
      OR aguardando_humano IS DISTINCT FROM false)
  `:`
    UPDATE whatsapp_threads SET modo_atendimento='AGUARDANDO',
      status_atendimento='AGUARDANDO_HUMANO',aguardando_humano=true,
      motivo_humano='Piloto supervisionado — IA desligada',atualizado_em=now()
    WHERE ativo=true AND (modo_atendimento IS DISTINCT FROM 'AGUARDANDO'
      OR status_atendimento IS DISTINCT FROM 'AGUARDANDO_HUMANO'
      OR aguardando_humano IS DISTINCT FROM true)
  `);
  if(ligar){
   await client.query(`DELETE FROM whatsapp_thread_etiquetas
     WHERE thread_id IN (SELECT id FROM whatsapp_threads WHERE ativo=true)
       AND etiqueta_id IN (SELECT id FROM whatsapp_etiquetas WHERE nome='ATENDIMENTO HUMANIZADO')`);
  }else{
   await client.query(`INSERT INTO whatsapp_etiquetas(nome,cor,ativo)
     VALUES ('ATENDIMENTO HUMANIZADO','#64748B',true)
     ON CONFLICT(nome) DO UPDATE SET ativo=true`);
   await client.query(`INSERT INTO whatsapp_thread_etiquetas(thread_id,etiqueta_id)
     SELECT t.id,e.id FROM whatsapp_threads t CROSS JOIN whatsapp_etiquetas e
     WHERE t.ativo=true AND e.nome='ATENDIMENTO HUMANIZADO'
     ON CONFLICT DO NOTHING`);
  }
  await client.query("COMMIT");
  return Response.json({ok:true,conversasAtualizadas:result.rowCount,ligadas:ligar,limpezaExecutada:false});
 }catch(e:any){await client.query("ROLLBACK").catch(()=>{});return Response.json({ok:false,erro:String(e?.message||e)},{status:500});}
 finally{client.release();}
}
