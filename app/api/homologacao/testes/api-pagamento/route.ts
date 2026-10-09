import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {POST as registrarPagamento} from "@/app/api/processos/[id]/pagamentos/route";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Homologação isolada obrigatória"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];
 try{
  await iniciarHomologacao();
  const c=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const desligadas=c?.automacao_ativa===false&&c?.fluxo_ia_ativo===false&&c?.followups_ativos===false;
  testes.push({nome:"Automações desligadas",passou:desligadas});if(!desligadas)throw Error("Automações ativas");
  const id="00000000-0000-4000-8000-000000000000";
  async function tentar(forma:string,valor:string,parcelas="1"){
   const dados=new FormData();dados.set("forma",forma);dados.set("valor",valor);dados.set("parcelas",parcelas);
   return registrarPagamento(new Request("https://homologacao.invalid/pagamentos",{method:"POST",body:dados}),{params:Promise.resolve({id})});
  }
  const forma=await tentar("INVALIDA","100");
  testes.push({nome:"API POST rejeita forma de pagamento inválida",passou:forma.status===400});
  const parcelas=await tentar("CARTAO","100","4");
  testes.push({nome:"API POST rejeita mais de três parcelas",passou:parcelas.status===400});
  const inexistente=await tentar("PIX","100");
  testes.push({nome:"API POST rejeita venda inexistente",passou:inexistente.status===400});
  const zero=await tentar("PIX","0");
  testes.push({nome:"API POST não aceita pagamento zero para venda inexistente",passou:zero.status===400});
  const count=(await db.query("SELECT count(*)::int n FROM processos WHERE id=$1",[id])).rows[0].n;
  testes.push({nome:"Nenhuma venda foi criada",passou:count===0});
  return Response.json({ok:testes.length===6&&testes.every(t=>t.passou),total:6,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Exercita a rota POST real somente com parâmetros inválidos e venda inexistente. Não comprova pagamento de venda válida, gravação integral nem operação com tabelas definitivas."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:6,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,250)},{status:500})}
}
