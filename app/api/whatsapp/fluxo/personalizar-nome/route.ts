import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const ids=new Set(["confirmar-dados-orcamento","aprovar-orcamento-pedido","confirmar-reposicao","aprovar-reposicao","ai-mv1glsjj-a1tu"]);
function alterar(doc:any){
 const nodes=Array.isArray(doc?.nodes)?doc.nodes:[];
 let modificados=0;
 const atualizados=nodes.map((n:any)=>{
   if(!ids.has(String(n.id))||n.type!=="ai")return n;
   const atual=String(n.text||"");
   if(/\{(?:primeiro_nome|nome_cliente)\}/i.test(atual))return n;
   if(!/^(Perfeito|Ótimo)!/.test(atual))return n;
   modificados++;
   return {...n,text:atual.replace(/^(Perfeito|Ótimo)!/,"$1, {primeiro_nome}!")};
 });
 return {doc:{...doc,nodes:atualizados},modificados};
}
export async function GET(){
 if(!await getSession())return Response.json({ok:false},{status:401});
 const r=await db.query("SELECT rascunho,publicado_em FROM whatsapp_fluxos WHERE id=1");
 const x=alterar(r.rows[0]?.rascunho||{nodes:[],edges:[]});
 return Response.json({ok:true,candidatos:x.modificados,publicadoAlterado:false,somenteLeitura:true});
}
export async function POST(request:Request){
 if(!await getSession())return Response.json({ok:false},{status:401});
 const body=await request.json().catch(()=>({}));
 if(body.confirmacao!=="PERSONALIZAR_NOME_NO_RASCUNHO")return Response.json({ok:false,erro:"Confirmação obrigatória"},{status:400});
 const c=await db.connect();
 try{
  await c.query("BEGIN");
  const r=await c.query("SELECT rascunho FROM whatsapp_fluxos WHERE id=1 FOR UPDATE");
  const x=alterar(r.rows[0]?.rascunho||{nodes:[],edges:[]});
  if(x.modificados)await c.query("UPDATE whatsapp_fluxos SET rascunho=$1::jsonb,atualizado_em=now() WHERE id=1",[JSON.stringify(x.doc)]);
  await c.query("COMMIT");
  return Response.json({ok:true,blocosAlterados:x.modificados,publicadoAlterado:false});
 }catch(e:any){await c.query("ROLLBACK");return Response.json({ok:false,erro:String(e.message||e)},{status:500});}
 finally{c.release();}
}
