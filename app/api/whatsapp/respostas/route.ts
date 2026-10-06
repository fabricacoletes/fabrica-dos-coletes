import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { ensureWhatsappAutomationSchema } from "@/lib/ensure-whatsapp-automation-schema";

export async function GET(){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappAutomationSchema();

  const r=await db.query(`
    SELECT id,codigo,comando,nome,gatilhos,texto,automatico,ativo,arquivo_nome,arquivo_mime_type,arquivo_tipo
    FROM whatsapp_respostas_automaticas
    ORDER BY CASE
      WHEN codigo='BOAS_VINDAS' THEN 0
      WHEN codigo='CADASTRO_CLIENTE' THEN 1
      WHEN codigo='EQUIPE_EMPRESA' THEN 2
      ELSE 3
    END, nome
  `);
  return Response.json({respostas:r.rows});
}

export async function POST(request:Request){
  const session=await getSession();
  if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
  await ensureWhatsappAutomationSchema();

  const body=await request.json().catch(()=>({}));
  const comando=String(body.comando??"").trim().toLowerCase();
  const nome=String(body.nome??"").trim();
  const texto=String(body.texto??"").trim();
  const gatilhos=Array.isArray(body.gatilhos)?body.gatilhos.map((x:any)=>String(x).trim()).filter(Boolean):[];
  if(!comando.startsWith("/")||!nome||!texto)return Response.json({ok:false,erro:"Comando, nome e texto são obrigatórios. O comando deve começar com /."},{status:400});

  try{
    const codigo=String(body.codigo??comando.slice(1)).trim().toUpperCase().replace(/[^A-Z0-9_]/g,"_");
    const r=await db.query(`
      INSERT INTO whatsapp_respostas_automaticas(codigo,comando,nome,gatilhos,texto,automatico,ativo)
      VALUES($1,$2,$3,$4,$5,$6,$7)
      RETURNING *
    `,[codigo,comando,nome,gatilhos,texto,body.automatico!==false,body.ativo!==false]);
    return Response.json({ok:true,resposta:r.rows[0]},{status:201});
  }catch(error:any){
    return Response.json({ok:false,erro:error?.code==="23505"?"Já existe um comando com esse nome ou código.":error?.message??"Não foi possível criar."},{status:400});
  }
}
