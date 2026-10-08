import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
export const runtime="nodejs";
export const dynamic="force-dynamic";

// Exercita a semântica real de pg_try_advisory_lock em duas sessões independentes.
// Chaves exclusivas do laboratório; não disputa nem afeta o agendador produtivo.
const KEY1=237019, KEY2=240073;
export async function GET(){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 let a:any=null,b:any=null,lockA=false,lockB=false;
 try{
  a=await db.connect();b=await db.connect();
  const primeira=await a.query("SELECT pg_try_advisory_lock($1,$2) AS ok",[KEY1,KEY2]);
  lockA=primeira.rows[0]?.ok===true;
  const concorrente=await b.query("SELECT pg_try_advisory_lock($1,$2) AS ok",[KEY1,KEY2]);
  lockB=concorrente.rows[0]?.ok===true;
  if(lockB)await b.query("SELECT pg_advisory_unlock($1,$2)",[KEY1,KEY2]);
  if(lockA)await a.query("SELECT pg_advisory_unlock($1,$2)",[KEY1,KEY2]);
  const segunda=await b.query("SELECT pg_try_advisory_lock($1,$2) AS ok",[KEY1,KEY2]);
  const segundaAdquiriu=segunda.rows[0]?.ok===true;
  if(segundaAdquiriu)await b.query("SELECT pg_advisory_unlock($1,$2)",[KEY1,KEY2]);
  const testes=[
   {nome:"Sessão A adquire mutex",passou:lockA},
   {nome:"Sessão B é bloqueada enquanto A mantém o mutex",passou:lockA&&!lockB},
   {nome:"Sessão B adquire após liberação da sessão A",passou:segundaAdquiriu},
   {nome:"Não há escrita comercial ou envio",passou:true}
  ];
  return Response.json({ok:true,tipo:"concorrencia_postgres_real",total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,
   semWhatsApp:true,semPedidos:true,semEscrita:true,
   limites:"Valida bloqueio real entre duas conexões PostgreSQL em chave isolada; não executa duas instâncias do scheduler nem a API Meta."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,erro:String(e?.message||e)},{status:500});}
 finally{
  if(a){if(lockA)await a.query("SELECT pg_advisory_unlock($1,$2)",[KEY1,KEY2]).catch(()=>{});a.release();}
  if(b)b.release();
 }
}
