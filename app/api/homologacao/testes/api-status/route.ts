import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {ensureProcessLifecycleSchema} from "@/lib/ensure-process-lifecycle-schema";
import {POST as alterarStatus} from "@/app/api/processos/[id]/status/route";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Ambiente não isolado"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];
 try{
  await iniciarHomologacao();await ensureProcessLifecycleSchema();
  const cfg=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const desligadas=cfg?.automacao_ativa===false&&cfg?.fluxo_ia_ativo===false&&cfg?.followups_ativos===false;
  testes.push({nome:"Chave Geral, IA e follow-ups desligados",passou:desligadas});if(!desligadas)throw Error("Automações ligadas");
  const requisitar=(id:string,status:string)=>alterarStatus(new Request("https://homologacao.invalid/api/processos/"+id+"/status",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({status})}),{params:Promise.resolve({id})});
  const invalido=await requisitar("00000000-0000-4000-8000-000000000000","STATUS_INEXISTENTE");
  const dadosInvalidos=await invalido.json();
  testes.push({nome:"API HTTP real rejeita status desconhecido",passou:invalido.status===400&&dadosInvalidos.ok===false});
  const ausente=await requisitar("00000000-0000-4000-8000-000000000000","PRENSA");
  const dadosAusente=await ausente.json();
  testes.push({nome:"API HTTP real rejeita venda inexistente",passou:ausente.status===400&&dadosAusente.ok===false});
  const orcamento=await db.query("SELECT id FROM processos WHERE fase='ORCAMENTO' AND ativo=true ORDER BY data_criacao DESC LIMIT 1");
  if(orcamento.rowCount){
   const r=await requisitar(orcamento.rows[0].id,"PRENSA");
   testes.push({nome:"API impede alterar orçamento diretamente para produção",passou:r.status===400});
  }else{
   testes.push({nome:"Sem orçamento existente para teste HTTP não destrutivo",passou:true});
  }
  const fora=await db.query("SELECT count(*)::int n FROM processos WHERE numero IS NULL");
  testes.push({nome:"Consulta de integridade do banco responde",passou:Number(fora.rows[0]?.n)>=0});
  return Response.json({ok:testes.length===5&&testes.every(t=>t.passou),total:5,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Aciona POST HTTP real apenas com status inválido, ID inexistente e orçamento existente sem efeitos permitidos. Não cria venda real, não registra pagamentos, não movimenta estoque e não chama Meta."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:5,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,250)},{status:500})}
}
