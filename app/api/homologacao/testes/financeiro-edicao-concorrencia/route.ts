import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "crypto";
import {ensureFinanceSchema} from "@/lib/ensure-finance-schema";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const tag="HOMOLOG-MUT79-"+randomUUID();const fixtures:{kind:"pagar"|"receber";id:string;desc:string}[]=[];
 const names=(kind:"pagar"|"receber")=>({table:kind==="pagar"?"contas_pagar":"contas_receber",ledger:kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk:kind==="pagar"?"conta_pagar_id":"conta_receber_id"});
 const clean=async(f:typeof fixtures[number])=>{const {table,ledger,fk}=names(f.kind);await db.query("DELETE FROM "+ledger+" p USING "+table+" c WHERE p."+fk+"=c.id AND c.id=$1 AND c.descricao=$2 AND c.observacoes=$3 AND p.observacao=$3 AND p.registrado_por=$4",[f.id,f.desc,tag,session.userId]);await db.query("DELETE FROM "+table+" c WHERE c.id=$1 AND c.descricao=$2 AND c.observacoes=$3 AND NOT EXISTS(SELECT 1 FROM "+ledger+" WHERE "+fk+"=c.id)",[f.id,f.desc,tag]);};
 try{
  await ensureFinanceSchema();const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  const call=async(kind:"pagar"|"receber",id:string,method:"PUT"|"DELETE"|"POST",body?:unknown)=>{const r=await fetch("http://127.0.0.1:"+port+"/api/financeiro/"+kind+"/"+id+(method==="POST"?"/pagamento":""),{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:body===undefined?undefined:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});return {status:r.status,body:await r.json().catch(()=>({}))}};
  const pay=(valor:number,key=randomUUID())=>({valor,observacao:tag,solicitacao_id:key});
  add("Automações desligadas no início",await off());
  for(const kind of ["pagar","receber"] as const){
   const {table,ledger,fk}=names(kind);
   const create=async(suffix:string,origem="MANUAL")=>{const desc=tag+"-"+kind+"-"+suffix;
    const q=kind==="pagar"?"INSERT INTO contas_pagar(descricao,observacoes,valor,valor_pago,status) VALUES($1,$2,1,0,'PENDENTE') RETURNING id":"INSERT INTO contas_receber(descricao,observacoes,cliente_nome_manual,valor,valor_pago,status,origem) VALUES($1,$2,'TESTE MUT79',1,0,'PENDENTE',$3) RETURNING id";
    const id=(await db.query(q,kind==="pagar"?[desc,tag]:[desc,tag,origem])).rows[0].id;const f={kind,id,desc};fixtures.push(f);add(kind+" fixture "+suffix+" própria criada",(await db.query("SELECT id FROM "+table+" WHERE id=$1 AND descricao=$2 AND observacoes=$3",[id,desc,tag])).rowCount===1);return f;};
   const input=(f:{desc:string},valor:number)=>({descricao:f.desc,observacoes:tag,valor,cliente_nome_manual:"TESTE MUT79"});
   const snapshot=async(id:string)=>{const row=(await db.query("SELECT valor,valor_pago,status FROM "+table+" WHERE id=$1",[id])).rows[0];const sum=(await db.query("SELECT count(*)::int AS n,COALESCE(sum(valor),0) AS pago FROM "+ledger+" WHERE "+fk+"=$1",[id])).rows[0];return {row,sum}};
   const missing=randomUUID();
   for(const method of ["PUT","DELETE"] as const){const invalid=await call(kind,"invalido",method,method==="PUT"?input({desc:tag},1):undefined);add(kind+" "+method+" rejeita UUID inválido",invalid.status===400&&invalid.body.ok===false);const absent=await call(kind,missing,method,method==="PUT"?input({desc:tag},1):undefined);add(kind+" "+method+" informa conta inexistente",absent.status===404&&absent.body.ok===false);}
   const a=await create("PAGA");let r=await call(kind,a.id,"POST",pay(.80));add(kind+" pagamento fictício inicial confirma 0,80",r.status===200&&r.body.ok===true);
   r=await call(kind,a.id,"PUT",input(a,.50));let s=await snapshot(a.id);add(kind+" edição abaixo do registrado rejeita e preserva razão",r.status===400&&Number(s.row?.valor)===1&&Number(s.row?.valor_pago)===.80&&s.sum.n===1&&Number(s.sum.pago)===.80);
   r=await call(kind,a.id,"DELETE");s=await snapshot(a.id);add(kind+" exclusão com pagamento rejeita sem apagar razão",r.status===409&&!!s.row&&s.sum.n===1&&Number(s.sum.pago)===.80);
   r=await call(kind,a.id,"PUT",input(a,1.20));s=await snapshot(a.id);add(kind+" edição válida preserva parcela e status parcial",r.status===200&&r.body.ok===true&&Number(s.row?.valor)===1.20&&Number(s.row?.valor_pago)===.80&&s.row?.status==="PARCIAL"&&Number(s.sum.pago)===.80);
   const b=await create("DISPUTA-EDICAO"),key=randomUUID();const race=await Promise.all([call(kind,b.id,"POST",pay(.80,key)),call(kind,b.id,"PUT",input(b,.50))]);
   add(kind+" edição e pagamento concorrentes aceitam apenas operação compatível",race.filter(x=>x.status===200&&x.body.ok===true).length===1&&race.filter(x=>x.status===400&&x.body.ok===false).length===1);
   s=await snapshot(b.id);const paymentWon=race[0].status===200;
   add(kind+" disputa mantém razão e total compatíveis",paymentWon?Number(s.row?.valor)===1&&Number(s.row?.valor_pago)===.80&&s.sum.n===1&&Number(s.sum.pago)===.80&&s.row?.status==="PARCIAL":Number(s.row?.valor)===.50&&Number(s.row?.valor_pago)===0&&s.sum.n===0&&s.row?.status==="PENDENTE");
   r=await call(kind,b.id,"POST",pay(.80,key));s=await snapshot(b.id);add(kind+" repetir após disputa não duplica nem excede total",paymentWon?r.status===200&&r.body.repetido===true&&s.sum.n===1&&Number(s.sum.pago)===.80:r.status===400&&s.sum.n===0&&Number(s.row?.valor_pago)===0);
   const c=await create("DISPUTA-EXCLUSAO");const deletion=await Promise.all([call(kind,c.id,"DELETE"),call(kind,c.id,"POST",pay(.30))]);
   add(kind+" exclusão e pagamento concorrentes têm resultado serial seguro",deletion[0].status===200?deletion[0].body.ok===true&&deletion[1].status===400&&deletion[1].body.ok===false:deletion[0].status===409&&deletion[1].status===200&&deletion[1].body.ok===true);
   s=await snapshot(c.id);add(kind+" disputa de exclusão não apaga pagamento confirmado",deletion[0].status===200?!s.row&&s.sum.n===0:!!s.row&&Number(s.row.valor_pago)===.30&&s.sum.n===1&&Number(s.sum.pago)===.30);
   const d=await create("EXCLUSAO-SEM-PAGAMENTO");r=await call(kind,d.id,"DELETE");s=await snapshot(d.id);add(kind+" exclusão sem pagamento remove conta própria",r.status===200&&r.body.ok===true&&!s.row&&s.sum.n===0);r=await call(kind,d.id,"DELETE");add(kind+" repetir exclusão informa ausência",r.status===404&&r.body.ok===false);
   const e=await create("RESUMO-DIVERGENTE");await db.query("UPDATE "+table+" SET valor_pago=0.30,status='PARCIAL' WHERE id=$1 AND descricao=$2 AND observacoes=$3",[e.id,e.desc,tag]);
   for(const method of ["PUT","DELETE"] as const){r=await call(kind,e.id,method,method==="PUT"?input(e,1.20):undefined);s=await snapshot(e.id);add(kind+" "+method+" bloqueia resumo divergente sem corrigir automaticamente",r.status===409&&Number(s.row?.valor)===1&&Number(s.row?.valor_pago)===.30&&s.sum.n===0);}
   if(kind==="receber"){const f=await create("ORIGEM-VENDA","VENDA");for(const method of ["PUT","DELETE"] as const){r=await call(kind,f.id,method,method==="PUT"?input(f,1.20):undefined);s=await snapshot(f.id);add("receber "+method+" não altera origem não manual",r.status===404&&Number(s.row?.valor)===1&&Number(s.row?.valor_pago)===0&&s.sum.n===0);}}
   for(const f of fixtures.filter(f=>f.kind===kind)){await clean(f);s=await snapshot(f.id);add(kind+" limpeza restrita de "+f.desc.slice(tag.length+1),!s.row&&s.sum.n===0);}
  }
  add("Automações permanecem desligadas",await off());return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Handlers HTTP reais de edição, exclusão e pagamento em onze contas fictícias próprias; concorrência por Promise.all e conferência do resultado serial válido. Não garante todas as ordens de escalonamento nem testa gravações diretas externas. Sem banco externo ou mensagens. Limpeza restrita aos marcadores e operador próprios."});
 }catch(e){return Response.json({ok:false,erro:String(e).slice(0,220),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500});}
 finally{for(const f of fixtures)await clean(f).catch(()=>{});}
}
