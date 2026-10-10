import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {converterOrcamento} from "@/lib/orcamento-conversao";
import {POST as aprovar} from "@/app/api/orcamentos/[id]/aprovar/route";
import {podeEntrarProducao,podeEntregar} from "@/lib/financeiro";
import {randomUUID} from "node:crypto";
import type {PoolClient} from "pg";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado"},{status:401});
 if(process.env.HOMOLOGACAO_ISOLADA!=="SIM"||process.env.RAILWAY_PROJECT_ID!=="0576e009-73a6-4963-8890-5be4b3d86885"||process.env.RAILWAY_ENVIRONMENT_ID!=="f7b83f65-2649-4cec-b65e-c22f9979fb47"||process.env.RAILWAY_SERVICE_ID!=="36d533d8-792e-40ad-87f0-d8e4810624e6")return Response.json({ok:false,erro:"Ambiente isolado obrigatório"},{status:403});
 const testes:{nome:string;passou:boolean}[]=[];let client:PoolClient|null=null,tx=false;
 const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const off=async()=>{const f=(await db.query("SELECT automacao_ativa,fluxo_ia_ativo,followups_ativos FROM whatsapp_configuracao WHERE id=1")).rows[0];return f?.automacao_ativa===false&&f?.fluxo_ia_ativo===false&&f?.followups_ativos===false;};
 const report=(erro?:string)=>({ok:!erro&&testes.length===21&&testes.every(t=>t.passou),total:21,aprovados:testes.filter(t=>t.passou).length,testes,erro,limite:"Executa a mesma rotina transacional utilizada pela API, sob pg_temp e rollback. Rejeições chamam o handler real. Não executa aprovação pela interface, pagamentos reais, produção ou Meta."});
 try{
  const seguro=await off();add("Automações desligadas antes dos testes",seguro);if(!seguro)throw Error("AUTOMACOES_ATIVAS");
  const call=(body:unknown)=>aprovar(new Request("https://homologacao.invalid",{method:"POST",body:JSON.stringify(body)}),{params:Promise.resolve({id:randomUUID()})});
  add("Handler rejeita forma de pagamento inválida",(await call({forma_pagamento:"DINHEIRO"})).status===400);
  add("Handler rejeita cartão em quatro parcelas",(await call({forma_pagamento:"CARTAO",parcelas_cartao:4})).status===400);
  client=await db.connect();await client.query("BEGIN");tx=true;
  await client.query(`CREATE TEMP TABLE processos(id uuid PRIMARY KEY,fase text,numero bigint,valor_total numeric,prazo_dias_uteis integer,status text,data_fechamento timestamptz,data_prevista_entrega timestamptz,forma_pagamento text,parcelas_cartao integer,reposicao boolean,valor_pago numeric,status_financeiro text,atualizado_em timestamptz,valor_entrada_acordado numeric);
  CREATE TEMP TABLE pagamentos(processo_id uuid,valor numeric);
  CREATE TEMP TABLE processo_historico(processo_id uuid,tipo_evento text,descricao text,usuario_id uuid,dados_anteriores jsonb,dados_novos jsonb);
  SET LOCAL search_path TO pg_temp;`);
  for(const pago of [0,300,400,500]){
   const id=randomUUID();await client.query("INSERT INTO processos(id,fase,numero,valor_total,valor_entrada_acordado) VALUES($1,'ORCAMENTO',$2,1000,400)",[id,900000+pago]);
   if(pago)await client.query("INSERT INTO pagamentos VALUES($1,$2)",[id,pago]);
   const result=await converterOrcamento(client,id,session.userId,"PIX",1,false);
   const p=(await client.query("SELECT * FROM processos WHERE id=$1",[id])).rows[0];
   add(`Conversão manual com ${pago/10}% preserva número e entrada acordada`,result.ok&&Number(result.numero)===900000+pago&&p.fase==="VENDA"&&Number(p.valor_entrada_acordado)===400);
   add(`${pago/10}% mantém saldo e status financeiro corretos`,Number(p.valor_pago)===pago&&p.status_financeiro===(pago?"PARCIAL":"PENDENTE")&&p.status==="LAYOUT_APROVACAO");
   add(`Conversão com ${pago/10}% não cria pagamentos`,Number((await client.query("SELECT count(*) n FROM pagamentos WHERE processo_id=$1",[id])).rows[0].n)===(pago?1:0));
   let repetida=false;try{await converterOrcamento(client,id,session.userId,"PIX",1,false)}catch(e){repetida=String(e).includes("já foi convertido")}
   add(`Conversão repetida com ${pago/10}% é rejeitada sem duplicar histórico`,repetida&&Number((await client.query("SELECT count(*) n FROM processo_historico WHERE processo_id=$1",[id])).rows[0].n)===1);
  }
  add("Produção exige entrada negociada e entrega exige quitação",!podeEntrarProducao({formaPagamento:"PIX",valorTotal:1000,valorPago:300,reposicao:false,valorEntradaAcordado:400})&&podeEntrarProducao({formaPagamento:"PIX",valorTotal:1000,valorPago:400,reposicao:false,valorEntradaAcordado:400})&&!podeEntregar(1000,500)&&podeEntregar(1000,1000));
  await client.query("ROLLBACK");tx=false;
  // Rollback também remove as tabelas temporárias criadas nesta transação.
  add("Rollback remove todas as tabelas fictícias e mantém automações desligadas",(await client.query("SELECT to_regclass('pg_temp.processos') AS t")).rows[0].t===null&&await off());
  return Response.json(report(),{headers:{"Cache-Control":"no-store"}});
 }catch(e){return Response.json(report(String(e).slice(0,300)),{status:500})}
 finally{if(client){if(tx)await client.query("ROLLBACK");client.release()}}
}
