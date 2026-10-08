import { getSession } from "@/lib/auth";
import { executarCicloSimulado, type EstadoFollowup, type FollowupSimulado } from "@/lib/whatsapp-followups-simulation";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 const session=await getSession();
 if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 const conf:FollowupSimulado[]=[
  {id:"ORCAMENTO-24h",contexto:"ORCAMENTO",horas:24,ativo:true,texto:"Lembrete 24 horas"},
  {id:"ORCAMENTO-72h",contexto:"ORCAMENTO",horas:72,ativo:true,texto:"Lembrete 72 horas"},
  {id:"REPOSICAO-24h",contexto:"REPOSICAO",horas:24,ativo:true,texto:"Lembrete 24 horas"},
  {id:"REPOSICAO-72h",contexto:"REPOSICAO",horas:72,ativo:true,texto:"Lembrete 72 horas"}
 ];
 const base:EstadoFollowup={idadeHoras:24,contexto:"ORCAMENTO",respondeu:false,modoIA:true,ativo:true,aguardandoHumano:false,concluido:false,chaveGeral:true,fluxoAtivo:true,followupsAtivos:true,enviosAnteriores:[]};
 const fixtures=[
  {nome:"23h não dispara",patch:{idadeHoras:23},esperado:null},
  {nome:"24h dispara primeiro",patch:{idadeHoras:24},esperado:"ORCAMENTO-24h"},
  {nome:"71h sem 24h dispara primeiro 24h",patch:{idadeHoras:71},esperado:"ORCAMENTO-24h"},
  {nome:"72h sem histórico dispara só 24h",patch:{idadeHoras:72},esperado:"ORCAMENTO-24h"},
  {nome:"72h com 24h enviado dispara 72h",patch:{idadeHoras:72,enviosAnteriores:["ORCAMENTO-24h"]},esperado:"ORCAMENTO-72h"},
  {nome:"72h com ambos enviados não duplica",patch:{idadeHoras:72,enviosAnteriores:["ORCAMENTO-24h","ORCAMENTO-72h"]},esperado:null},
  {nome:"Resposta do cliente cancela",patch:{respondeu:true,idadeHoras:80},esperado:null},
  {nome:"Chave Geral desligada",patch:{chaveGeral:false,idadeHoras:80},esperado:null},
  {nome:"Fluxo da IA desligado",patch:{fluxoAtivo:false,idadeHoras:80},esperado:null},
  {nome:"Follow-ups desligados",patch:{followupsAtivos:false,idadeHoras:80},esperado:null},
  {nome:"Atendimento humano bloqueia",patch:{aguardandoHumano:true,idadeHoras:80},esperado:null},
  {nome:"Conversa inativa bloqueia",patch:{ativo:false,idadeHoras:80},esperado:null},
  {nome:"Pedido concluído bloqueia",patch:{concluido:true,idadeHoras:80},esperado:null},
  {nome:"Reposição 24h",patch:{contexto:"REPOSICAO",idadeHoras:24},esperado:"REPOSICAO-24h"},
  {nome:"Reposição 72h após 24h",patch:{contexto:"REPOSICAO",idadeHoras:72,enviosAnteriores:["REPOSICAO-24h"]},esperado:"REPOSICAO-72h"}
 ] as Array<{nome:string;patch:Partial<EstadoFollowup>;esperado:string|null}>;
 const casos=fixtures.map((c,i)=>{
  const r=executarCicloSimulado({...base,...c.patch},conf);
  return {numero:i+1,nome:c.nome,esperado:c.esperado,obtido:r.proximo,aprovado:r.proximo===c.esperado};
 });
 const primeiro=executarCicloSimulado({...base,idadeHoras:75},conf);
 const segundo=executarCicloSimulado(primeiro.novoEstado,conf);
 const terceiro=executarCicloSimulado(segundo.novoEstado,conf);
 const sequencial=primeiro.proximo==="ORCAMENTO-24h"&&segundo.proximo==="ORCAMENTO-72h"&&terceiro.proximo===null;
 casos.push({numero:16,nome:"Dois lembretes em ciclos distintos e nenhum terceiro",esperado:"24h → 72h → nenhum",obtido:(primeiro.proximo||"nenhum")+" → "+(segundo.proximo||"nenhum")+" → "+(terceiro.proximo||"nenhum"),aprovado:sequencial});
 return Response.json({ok:true,tipo:"followups_dryrun_sem_envio",total:casos.length,aprovados:casos.filter(c=>c.aprovado).length,casos,
  mensagensReais:0,escritasBanco:0,chavesNaoAlteradas:true,
  observacao:"A simulação não executa cron, consulta de conversa real, concorrência entre processos ou API da Meta. Esses pontos exigem teste integrado separado."
 },{headers:{"Cache-Control":"no-store"}});
}
