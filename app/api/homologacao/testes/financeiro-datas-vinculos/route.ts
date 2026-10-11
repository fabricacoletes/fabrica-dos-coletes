import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "crypto";
import {ensureFinanceSchema} from "@/lib/ensure-finance-schema";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const tag="HOMOLOG-DATE81-"+randomUUID(),parties:{table:string;id:string;field:string}[]=[];
 const cleanup=async()=>{
  for(const kind of ["pagar","receber"]){const table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id";
   await db.query("DELETE FROM "+table+" c WHERE descricao=$1 AND observacoes=$1 AND COALESCE(valor_pago,0)=0 AND NOT EXISTS(SELECT 1 FROM "+ledger+" WHERE "+fk+"=c.id)",[tag]);
  }
  for(const p of parties)await db.query("DELETE FROM "+p.table+" WHERE id=$1 AND "+p.field+"=$2",[p.id,tag]);
 };
 try{
  await ensureFinanceSchema();const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  add("Automações desligadas antes dos testes",await off());
  for(const kind of ["pagar","receber"] as const){
   const table=kind==="pagar"?"contas_pagar":"contas_receber",partyTable=kind==="pagar"?"fornecedores":"clientes",field=kind==="pagar"?"nome_razao_social":"nome",partyField=kind==="pagar"?"fornecedor_id":"cliente_id";
   const party=(await db.query("INSERT INTO "+partyTable+"("+field+",ativo) VALUES($1,true) RETURNING id",[tag])).rows[0].id;parties.push({table:partyTable,id:party,field});
   const base={descricao:tag,observacoes:tag,valor:1,vencimento:"2028-02-29",cliente_nome_manual:"TESTE DATE81",[partyField]:party};
   const call=async(method:"POST"|"PUT",body:unknown,id?:string)=>{const r=await fetch("http://127.0.0.1:"+port+"/api/financeiro/"+kind+(id?"/"+id:""),{method,headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:JSON.stringify(body),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});return {status:r.status,body:await r.json().catch(()=>({}))}};
   const invalid:[string,unknown][]=[
    ["data impossível",{...base,vencimento:"2027-02-29"}],["século não bissexto",{...base,vencimento:"2100-02-29"}],
    ["dia excedente",{...base,vencimento:"2028-04-31"}],["mês inválido",{...base,vencimento:"2028-13-01"}],
    ["ano zero",{...base,vencimento:"0000-01-01"}],["formato local",{...base,vencimento:"29/02/2028"}],
    ["data com horário",{...base,vencimento:"2028-02-29T00:00:00Z"}],["data objeto",{...base,vencimento:{}}],
    ["referência inválida",{...base,[partyField]:"invalido"}],["referência objeto",{...base,[partyField]:{}}],
    ["referência inexistente",{...base,[partyField]:randomUUID()}],["descrição objeto",{...base,descricao:{}}],
    ["observação objeto",{...base,observacoes:{}}],["corpo lista",[]],["corpo nulo",null]
   ];
   if(kind==="receber")invalid.push(["cliente ausente",{...base,cliente_id:null,cliente_nome_manual:""}],["nome manual objeto",{...base,cliente_id:null,cliente_nome_manual:{}}]);
   for(const [label,input] of invalid){const r=await call("POST",input);add(kind+" POST rejeita "+label+" sem gravar",r.status===400&&(await db.query("SELECT id FROM "+table+" WHERE descricao=$1 OR observacoes=$1",[tag])).rowCount===0);}
   const created=await call("POST",base),id=created.body.id;add(kind+" POST aceita data bissexta e vínculo fictício",created.status===201&&typeof id==="string");if(!id)throw Error("Conta fictícia não criada.");
   const snapshot=async()=>{const r=(await db.query("SELECT descricao,observacoes,valor,valor_pago,status,to_char(vencimento,'YYYY-MM-DD') AS data,"+partyField+" AS party FROM "+table+" WHERE id=$1",[id])).rows[0];return r;};
   const initial=await snapshot();add(kind+" vínculo e data persistem sem pagamento",initial?.data==="2028-02-29"&&initial.party===party&&Number(initial.valor_pago)===0&&initial.status==="PENDENTE");
   for(const [label,input] of invalid){const r=await call("PUT",input,id);add(kind+" PUT rejeita "+label+" preservando conta",r.status===400&&JSON.stringify(await snapshot())===JSON.stringify(initial));}
   for(const date of ["2000-02-29","2028-01-01",null]){const r=await call("PUT",{...base,vencimento:date},id);add(kind+" PUT aceita "+(date||"sem vencimento"),r.status===200&&(await snapshot()).data===date);}
   const unlinked=await call("PUT",{...base,[partyField]:null,vencimento:null},id);add(kind+" remoção de vínculo mantém cadastro manual válido",unlinked.status===200&&(await snapshot()).party===null);
   const ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id";
   add(kind+" testes não criam lançamentos",(await db.query("SELECT id FROM "+ledger+" WHERE "+fk+"=$1",[id])).rowCount===0);
  }
  await cleanup();for(const table of ["contas_pagar","contas_receber"])add(table+" fixtures removidas",(await db.query("SELECT id FROM "+table+" WHERE descricao=$1 OR observacoes=$1",[tag])).rowCount===0);
  for(const p of parties)add(p.table+" cadastro fictício removido",(await db.query("SELECT id FROM "+p.table+" WHERE id=$1",[p.id])).rowCount===0);
  add("Automações permanecem desligadas",await off());
  return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"HTTP real de cadastro e edição, datas civis, tipos e referências existentes fictícias. Limpeza restrita aos próprios dados. Não registra pagamentos, usa clientes reais ou envia mensagens. Não cobre todas as disputas de exclusão de cadastros."});
 }catch(e){return Response.json({ok:false,erro:String(e).slice(0,220),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500})}
 finally{await cleanup()}
}
