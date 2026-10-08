import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
export const runtime="nodejs";
export async function GET(){
 const session=await getSession();
 if(!session)return Response.json({ok:false},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM")return Response.json({ok:false},{status:403});
 const [clientes,conversas,pedidos]=await Promise.all([
  db.query("SELECT count(*)::int AS total FROM clientes WHERE nome='CLIENTE FICTICIO DE HOMOLOGACAO'"),
  db.query("SELECT count(*)::int AS total FROM whatsapp_threads WHERE nome='CLIENTE FICTICIO DE HOMOLOGACAO'"),
  db.query("SELECT count(*)::int AS total FROM processos WHERE origem='WHATSAPP' AND observacoes LIKE '%HOMOLOGACAO%'")
 ]);
 const counts={clientes:clientes.rows[0].total,conversas:conversas.rows[0].total,pedidos:pedidos.rows[0].total};
 return Response.json({ok:Object.values(counts).every(n=>n===0),contagens:counts,nenhumaEscrita:true,limite:"Contagem em leitura pelos identificadores do teste anterior; não cobre registros órfãos com nomes diferentes."});
}
