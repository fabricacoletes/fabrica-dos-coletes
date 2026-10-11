import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {SignJWT} from "jose";
import {cookies} from "next/headers";
import {randomUUID} from "crypto";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const f=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
 if(f?.automacao_ativa!==false||f?.fluxo_ia_ativo!==false||f?.followups_ativos!==false)return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 const testes:{nome:string;passou:boolean}[]=[{nome:"Chave Geral, IA e follow-ups desligados",passou:true}];
 const id=randomUUID();
 if((await db.query("SELECT id FROM clientes WHERE id=$1 UNION ALL SELECT id FROM vendedores WHERE id=$1",[id])).rowCount)throw Error("Identificador fictício já existente.");
 const rejected=await new SignJWT({userId:id,usuario:"HOMOLOG_NAO_EXISTE",nome:"Usuario ficticio inexistente"}).setProtectedHeader({alg:"HS256"}).setIssuedAt().setExpirationTime("1m").sign(new TextEncoder().encode(process.env.AUTH_SECRET!));
 const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
 const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta local inválida.");
 const call=async(method:string,cookie?:string)=>{
  const headers:Record<string,string>={"Content-Type":"application/json"};if(cookie)headers.Cookie="fdc_session="+cookie;
  const r=await fetch("http://127.0.0.1:"+port+"/api/clientes"+(["PUT","PATCH","DELETE"].includes(method)?"/"+id:""),{method,headers,body:["POST","PUT","PATCH"].includes(method)?JSON.stringify({}):undefined,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
  return {status:r.status,body:await r.json().catch(()=>({}))};
 };
 for(const [nome,cookie] of [["sem sessão",undefined],["token inválido","homolog-invalido"],["JWT de usuário inexistente",rejected]] as const){
  for(const method of ["GET","POST","PUT","PATCH","DELETE"]){
   const r=await call(method,cookie);testes.push({nome:method+" "+nome+" rejeitado",passou:r.status===401&&r.body.ok===false});
  }
 }
 testes.push({nome:"GET autenticado continua disponível",passou:(await call("GET",auth)).status===200});
 testes.push({nome:"POST autenticado mantém validação de nome sem criar cadastro",passou:(await call("POST",auth)).status===400});
 testes.push({nome:"PUT autenticado mantém validação de nome",passou:(await call("PUT",auth)).status===400});
 testes.push({nome:"PATCH autenticado rejeita identificador inexistente",passou:(await call("PATCH",auth)).status===404});
 return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"HTTP real no loopback. Não cria, edita ou exclui clientes; usa identificador inexistente e corpos vazios. Token de usuário fictício de curta duração não é retornado nem persistido. Não testa permissões por cargo ou CRUD completo."});
}
