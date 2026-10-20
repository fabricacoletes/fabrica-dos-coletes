import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
export const runtime="nodejs";
export const dynamic="force-dynamic";

// Auditoria somente leitura. Nunca executa DELETE, TRUNCATE ou UPDATE.
const tabelas=[
  "clientes","processos","processo_itens","whatsapp_threads",
  "whatsapp_thread_mensagens","whatsapp_thread_etiquetas",
  "whatsapp_webhook_eventos","agenda_eventos","calendario_eventos",
  "contas_receber","contas_pagar","financeiro_lancamentos"
] as const;
export async function GET(){
  if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  const contagens:Record<string,number|null>={};
  for(const tabela of tabelas){
    try{
      const existe=await db.query("SELECT to_regclass($1)::text AS nome",["public."+tabela]);
      if(!existe.rows[0]?.nome){contagens[tabela]=null;continue;}
      const resultado=await db.query('SELECT COUNT(*)::int AS total FROM "'+tabela+'"');
      contagens[tabela]=Number(resultado.rows[0]?.total||0);
    }catch{contagens[tabela]=null;}
  }
  return Response.json({
    ok:true,somenteLeitura:true,limpezaExecutada:false,
    prerequisito:"Homologação integral do fluxograma e autorização final do responsável",
    contagens,
    preservar:["produtos","whatsapp_configuracao","fluxograma publicado","integrações e sessão de fotos"]
  },{headers:{"Cache-Control":"no-store"}});
}
