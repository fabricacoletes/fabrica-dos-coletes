import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {iniciarHomologacao} from "@/lib/homologacao-init";
import {ensureProcessLifecycleSchema} from "@/lib/ensure-process-lifecycle-schema";
import {podeEntrarProducao,podeEntregar} from "@/lib/financeiro";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885")return Response.json({ok:false,erro:"Banco isolado obrigatório"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];let client:any=null;let tx=false;
 try{
  await iniciarHomologacao();await ensureProcessLifecycleSchema();
  const cfg=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];
  const off=cfg?.automacao_ativa===false&&cfg?.fluxo_ia_ativo===false&&cfg?.followups_ativos===false;
  testes.push({nome:"Chaves de automação desligadas",passou:off});if(!off)throw Error("Automação ligada");
  client=await db.connect();await client.query("BEGIN");tx=true;
  const c=(await client.query("INSERT INTO clientes(nome,ativo) VALUES('CLIENTE ENTRADA LAB',true) RETURNING id")).rows[0];
  const p=(await client.query("INSERT INTO processos(cliente_id,equipe_empresa,fase,status,valor_total,valor_pago,forma_pagamento,ativo) VALUES($1,'TIME ENTRADA LAB','VENDA','LAYOUT_APROVACAO',1000,0,'PIX',true) RETURNING id",[c.id])).rows[0];
  testes.push({nome:"Venda fictícia criada sem modificar produção",passou:Boolean(p.id)});
  await client.query("UPDATE processos SET valor_entrada_acordado=500 WHERE id=$1",[p.id]);
  const primeiro=(await client.query("SELECT valor_entrada_acordado FROM processos WHERE id=$1",[p.id])).rows[0];
  testes.push({nome:"Entrada negociada de R$ 500 salva e recuperada",passou:Number(primeiro.valor_entrada_acordado)===500});
  const status=(valorPago:number,entrada:number|null)=>podeEntrarProducao({formaPagamento:"PIX",valorTotal:1000,valorPago,reposicao:false,valorEntradaAcordado:entrada});
  testes.push({nome:"R$ 499 não libera produção com entrada de R$ 500",passou:!status(499,500)});
  testes.push({nome:"R$ 500 não libera produção: PIX exige mínimo de 60%",passou:!status(500,500)});
  testes.push({nome:"R$ 600 libera produção com entrada negociada de R$ 500",passou:status(600,500)});
  await client.query("UPDATE processos SET valor_entrada_acordado=400 WHERE id=$1",[p.id]);
  const segundo=(await client.query("SELECT valor_entrada_acordado FROM processos WHERE id=$1",[p.id])).rows[0];
  testes.push({nome:"Entrada negociada de R$ 400 não dispensa mínimo PIX de 60%",passou:Number(segundo.valor_entrada_acordado)===400&&!status(400,400)&&!status(599.99,400)&&status(600,400)});
  testes.push({nome:"Entrada negociada de R$ 700 exige R$ 700 para liberar",passou:!status(600,700)&&status(700,700)});
  testes.push({nome:"Sem entrada registrada não há liberação automática",passou:!status(500,null)});
  testes.push({nome:"Pagamento parcial não permite entrega",passou:!podeEntregar(1000,500)});
  testes.push({nome:"Quitação total permite entrega",passou:podeEntregar(1000,1000)});
  await client.query("ROLLBACK");tx=false;
  const residue=(await db.query("SELECT count(*)::int n FROM processos WHERE id=$1",[p.id])).rows[0].n;
  testes.push({nome:"Rollback remove todos os dados fictícios",passou:residue===0});
  return Response.json({ok:testes.length===12&&testes.every(t=>t.passou),total:12,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Testa gravação e leitura reais no PostgreSQL isolado em transação revertida, mais regras financeiras. Não aciona HTTP PATCH, interface, movimentação de estoque, pagamentos ou Meta."},{headers:{"Cache-Control":"no-store"}});
 }catch(e:any){return Response.json({ok:false,total:12,aprovados:testes.filter(t=>t.passou).length,testes,erro:String(e?.message||e).slice(0,300)},{status:500});}
 finally{if(tx&&client)await client.query("ROLLBACK").catch(()=>{});if(client)client.release();}
}
