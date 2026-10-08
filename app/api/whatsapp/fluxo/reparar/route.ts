import { getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { corrigirQuatroConectores } from "@/lib/whatsapp-flow-repair";
export const runtime="nodejs";
export const dynamic="force-dynamic";
// Suporta rascunhos nos quais o Início já foi consolidado (3 pendências)
// e rascunhos ainda com as 4 pendências originais.
const reparoSeguro=(d:any,antes:number,depois:number)=>d.aplicavel&&(antes===3||antes===4)&&depois===0&&d.removidas.length>=antes&&d.pendentes.length===0;
const contarSaidas=(edges:any[])=>{
 const grouped=new Map<string,number>();
 for(const e of edges){const key=String(e.from)+"|"+String(e.sourceHandle||"__default");grouped.set(key,(grouped.get(key)||0)+1);}
 return [...grouped.values()].filter(n=>n>1).length;
};
export async function GET(){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 const r=await db.query("SELECT rascunho,atualizado_em FROM whatsapp_fluxos WHERE id=1");
 const atual=r.rows[0]?.rascunho;
 if(!atual?.nodes?.length||!Array.isArray(atual.edges))return Response.json({ok:false,erro:"Rascunho não encontrado."},{status:404});
 const d=corrigirQuatroConectores(atual);
 const original=contarSaidas(atual.edges),depois=contarSaidas(d.rascunho.edges);
 return Response.json({ok:true,somenteLeitura:true,versaoRascunho:r.rows[0].atualizado_em,conectoresAntes:original,conectoresDepois:depois,
  aplicavel:reparoSeguro(d,original,depois),removidas:d.removidas,diagnosticos:d.diagnosticos,pendentes:d.pendentes,
  publicadoAlterado:false,nota:"Prévia baseada no rascunho salvo. Não executa a IA nem altera qualquer bloco."},{headers:{"Cache-Control":"no-store"}});
}
export async function POST(request:Request){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 const body=await request.json().catch(()=>null);
 if(body?.acao!=="aplicar"||!body?.versaoRascunho)return Response.json({ok:false,erro:"Ação ou versão do rascunho inválida."},{status:400});
 const client=await db.connect();
 try{
  await client.query("BEGIN");
  const r=await client.query("SELECT rascunho,atualizado_em FROM whatsapp_fluxos WHERE id=1 FOR UPDATE");
  const row=r.rows[0],atual=row?.rascunho;
  if(!atual?.nodes?.length||!Array.isArray(atual?.edges))throw new Error("Rascunho ausente.");
  if(new Date(row.atualizado_em).toISOString()!==new Date(body.versaoRascunho).toISOString())throw new Error("Rascunho foi alterado depois da prévia. Gere uma nova análise.");
  const d=corrigirQuatroConectores(atual),antes=contarSaidas(atual.edges),depois=contarSaidas(d.rascunho.edges);
  if(!reparoSeguro(d,antes,depois)){
   throw new Error("O grafo não atende às correções seguras previstas; nenhuma alteração foi aplicada.");
  }
  await client.query(`
    CREATE TABLE IF NOT EXISTS whatsapp_fluxo_backups(
      id bigserial PRIMARY KEY,
      rascunho jsonb NOT NULL,
      criado_em timestamptz NOT NULL DEFAULT now(),
      motivo text NOT NULL
    )
  `);
  await client.query("INSERT INTO whatsapp_fluxo_backups(rascunho,motivo) VALUES($1::jsonb,$2)",[JSON.stringify(atual),"Backup antes de corrigir os conectores pendentes"]);
  await client.query("UPDATE whatsapp_fluxos SET rascunho=$1::jsonb,atualizado_em=now() WHERE id=1",[JSON.stringify(d.rascunho)]);
  await client.query("COMMIT");
  return Response.json({ok:true,removidas:d.removidas.length,conectoresAntes:antes,conectoresDepois:depois,
   diagnosticos:d.diagnosticos,publicadoAlterado:false,backupCriado:true,
   nota:"Alterado somente o rascunho; versão publicada permanece intacta."});
 }catch(error:any){
  await client.query("ROLLBACK").catch(()=>{});
  return Response.json({ok:false,erro:String(error?.message||error)},{status:409});
 }finally{client.release();}
}
