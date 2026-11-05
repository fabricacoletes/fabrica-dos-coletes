import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import {readStoredFile as access} from "@/lib/private-file-storage";
export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function GET(){
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
  try{
    const t=await db.query("SELECT to_regclass('public.whatsapp_catalogo_midias') AS tabela");
    if(!t.rows[0]?.tabela)return Response.json({ok:false,erro:"Biblioteca de catálogo não encontrada"});
    const r=await db.query("SELECT categoria,ativo,arquivo_path FROM whatsapp_catalogo_midias");
    const categorias:Record<string,{total:number;ativas:number;arquivos_acessiveis:number;arquivos_ausentes:number}>={};
    for(const m of r.rows){
      const nome=String(m.categoria);
      const item=categorias[nome]??={total:0,ativas:0,arquivos_acessiveis:0,arquivos_ausentes:0};
      item.total++;
      if(m.ativo){
        item.ativas++;
        try{await access(m.arquivo_path);item.arquivos_acessiveis++;}catch{item.arquivos_ausentes++;}
      }
    }
    return Response.json({ok:true,categorias,observacao:"Diagnóstico de leitura. Não envia fotos nem altera biblioteca; paths não são expostos."});
  }catch(e:any){return Response.json({ok:false,erro:String(e?.message||e)},{status:500});}
}
