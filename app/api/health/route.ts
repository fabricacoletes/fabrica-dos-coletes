import { db } from "@/lib/db";
import { iniciarHomologacao } from "@/lib/homologacao-init";
export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(){
 try{
  await iniciarHomologacao();
  const [b,c,p,u]=await Promise.all([
   db.query("SELECT current_database() AS nome"),
   db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1"),
   db.query("SELECT count(*)::int AS total FROM produtos"),
   db.query("SELECT count(*)::int AS total FROM vendedores")
  ]);
  const flags=c.rows[0]||{};
  const desligada=flags.automacao_ativa===false&&flags.fluxo_ia_ativo===false&&flags.followups_ativos===false;
  return Response.json({ok:desligada,ambiente:"HOMOLOGACAO_ISOLADA",banco:"proprio",
   produtosFicticios:p.rows[0].total,usuariosTeste:u.rows[0].total,
   whatsappDesligado:desligada,mensagensExternasBloqueadas:true,
   cronDesativado:true,projetoRailwayCorreto:process.env.RAILWAY_PROJECT_ID==="0576e009-73a6-4963-8890-5be4b3d86885",
   numeroBanco:b.rows[0].nome
  },{status:desligada?200:503,headers:{"Cache-Control":"no-store"}});
 }catch(e:any){
  console.error("[homologacao-bootstrap]",String(e?.message||e));
  return Response.json({ok:false,ambiente:"HOMOLOGACAO_ISOLADA",erro:"Inicialização isolada indisponível"},{status:503});
 }
}
