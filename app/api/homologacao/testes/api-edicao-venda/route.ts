import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {ensureProcessLifecycleSchema} from "@/lib/ensure-process-lifecycle-schema";
import {PATCH as editarVenda} from "@/app/api/vendas/[id]/route";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Homologação isolada obrigatória"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];
 try{
  await iniciarHomologacao();await ensureProcessLifecycleSchema();
  const cfg=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const seguro=cfg?.automacao_ativa===false&&cfg?.fluxo_ia_ativo===false&&cfg?.followups_ativos===false;
  testes.push({nome:"Automações permanecem desligadas",passou:seguro});if(!seguro)throw Error("Automações ligadas");
  const id="00000000-0000-4000-8000-000000000000";
  const patch=(body:any)=>editarVenda(new Request("https://homologacao.invalid/api/vendas/"+id,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}),{params:Promise.resolve({id})});
  const vazia=await patch({});
  testes.push({nome:"PATCH real rejeita edição vazia",passou:vazia.status===400});
  const zero=await patch({valor_entrada_acordado:0});
  testes.push({nome:"PATCH real rejeita entrada acordada zero",passou:zero.status===400});
  const negativa=await patch({valor_entrada_acordado:-10});
  testes.push({nome:"PATCH real rejeita entrada negativa",passou:negativa.status===400});
  const invalida=await patch({valor_entrada_acordado:"abc"});
  testes.push({nome:"PATCH real rejeita entrada não numérica",passou:invalida.status===400});
  const status=await patch({status:"STATUS_INEXISTENTE"});
  testes.push({nome:"PATCH real rejeita status inválido",passou:status.status===400});
  const ausente=await patch({valor_entrada_acordado:400});
  testes.push({nome:"PATCH real não altera venda inexistente",passou:ausente.status===404});
  const banco=await db.query("SELECT count(*)::int n FROM processos WHERE id=$1",[id]);
  testes.push({nome:"Nenhum pedido foi criado pelos testes HTTP",passou:Number(banco.rows[0].n)===0});
  return Response.json({ok:testes.length===8&&testes.every(x=>x.passou),total:8,aprovados:testes.filter(x=>x.passou).length,testes,limite:"Chama a função HTTP PATCH real com payloads inválidos e UUID inexistente, sem qualquer mutação bem-sucedida. Não valida edição de venda existente, pagamento, estoque ou entrega integrados."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:8,aprovados:testes.filter(x=>x.passou).length,testes,erro:String(e?.message||e).slice(0,280)},{status:500})}
}
