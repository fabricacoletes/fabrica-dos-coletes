import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { adicionarBlocosEditaveisCatalogo } from "@/lib/whatsapp-catalog-flow-blocks";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 const r=await db.query("SELECT rascunho FROM whatsapp_fluxos WHERE id=1");
 const draft=r.rows[0]?.rascunho;
 const teste=adicionarBlocosEditaveisCatalogo(draft);
 const ids=["pos-catalogo-camisas","pos-catalogo-coletes","pos-catalogo-shorts","pos-catalogo-abadas"];
 const blocos=ids.map(id=>({id,encontrado:Boolean(teste?.nodes?.some((n:any)=>n.id===id)),
  entradas:teste?.edges?.filter((e:any)=>e.to===id).length||0,
  saidas:teste?.edges?.filter((e:any)=>e.from===id).length||0}));
 return Response.json({ok:blocos.every(b=>b.encontrado&&b.entradas>0&&b.saidas===3),blocos,
 observacao:"Simulação sem gravar ou publicar o fluxograma."});
}
