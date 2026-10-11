import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {cookies} from "next/headers";
import {randomUUID} from "crypto";
import {ensureFinanceSchema} from "@/lib/ensure-finance-schema";
import {ensureManualAccountIdempotencySchema} from "@/lib/manual-account-idempotency";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
import {readManualAccountDraft,saveManualAccountDraft,discardRejectedManualAccountDraft} from "@/lib/manual-account-recovery";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const tag="HOMOLOG-REJECT86-"+randomUUID(),keys:string[]=[];let schema=false;
 const cleanup=async()=>{if(!schema)return;for(const kind of ["pagar","receber"]){
  const table=kind==="pagar"?"contas_pagar":"contas_receber",ledger=kind==="pagar"?"pagamentos_contas_pagar":"recebimentos_manuais",fk=kind==="pagar"?"conta_pagar_id":"conta_receber_id";
  await db.query("DELETE FROM contas_manuais_solicitacoes s WHERE usuario_id=$1 AND tipo=$2 AND solicitacao_id=ANY($3::uuid[]) AND (NOT EXISTS(SELECT 1 FROM "+table+" WHERE id=s.conta_id) OR EXISTS(SELECT 1 FROM "+table+" c WHERE c.id=s.conta_id AND c.observacoes=$4 AND COALESCE(c.valor_pago,0)=0 AND NOT EXISTS(SELECT 1 FROM "+ledger+" WHERE "+fk+"=c.id)))",[session.userId,kind,keys,tag]);
  await db.query("DELETE FROM "+table+" c WHERE observacoes=$1 AND COALESCE(valor_pago,0)=0 AND NOT EXISTS(SELECT 1 FROM "+ledger+" WHERE "+fk+"=c.id)",[tag]);
 }};
 try{
  await ensureFinanceSchema();await ensureManualAccountIdempotencySchema();schema=true;
  const auth=(await cookies()).get("fdc_session")?.value;if(!auth)throw Error("Sessão indisponível.");
  const port=Number(process.env.PORT||8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error("Porta inválida.");
  add("Automações desligadas antes das rejeições",await off());
  for(const kind of ["pagar","receber"] as const){
   const table=kind==="pagar"?"contas_pagar":"contas_receber",map=new Map<string,string>(),storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v)},removeItem:(k:string)=>{map.delete(k)}};
   const base={descricao:tag,valor:"1.00",vencimento:"2028-02-29",observacoes:tag,solicitacao_id:randomUUID(),...(kind==="pagar"?{fornecedor_id:""}:{cliente_id:"",cliente_nome_manual:"TESTE UI86"})};
   const other=randomUUID();saveManualAccountDraft(storage,other,kind,base);
   for(const change of [{descricao:"   "},{valor:"0.001"},{vencimento:"2027-02-29"}]){
    const draft={...base,...change,solicitacao_id:randomUUID()};keys.push(draft.solicitacao_id);saveManualAccountDraft(storage,session.userId,kind,draft);
    const r=await fetch("http://127.0.0.1:"+port+"/api/financeiro/"+kind,{method:"POST",headers:{"Content-Type":"application/json",Cookie:"fdc_session="+auth},body:JSON.stringify(draft),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)}),body=await r.json().catch(()=>({}));
    const field=Object.keys(change)[0];add(kind+" "+field+" inválido retorna rejeição 400",r.status===400&&body.ok===false);
    add(kind+" "+field+" inválido não cria conta",(await db.query("SELECT id FROM "+table+" WHERE observacoes=$1",[tag])).rowCount===0);
    add(kind+" "+field+" inválido não consome chave",(await db.query("SELECT conta_id FROM contas_manuais_solicitacoes WHERE usuario_id=$1 AND tipo=$2 AND solicitacao_id=$3",[session.userId,kind,draft.solicitacao_id])).rowCount===0);
    const discarded=discardRejectedManualAccountDraft(storage,session.userId,kind,r.status);add(kind+" "+field+" rejeitado descarta tentativa",discarded&&readManualAccountDraft(storage,session.userId,kind)===null);
   }
   for(const status of [409,503,500,200]){saveManualAccountDraft(storage,session.userId,kind,base);add(kind+" resposta "+status+" não descarta como rejeição",!discardRejectedManualAccountDraft(storage,session.userId,kind,status)&&JSON.stringify(readManualAccountDraft(storage,session.userId,kind))===JSON.stringify(base));}
   add(kind+" descarte mantém tentativa de outro operador",JSON.stringify(readManualAccountDraft(storage,other,kind))===JSON.stringify(base));
   let threw=false;try{discardRejectedManualAccountDraft({...storage,removeItem:()=>{}},session.userId,kind,400)}catch{threw=true}
   add(kind+" falha de descarte preserva tentativa e sinaliza erro",threw&&readManualAccountDraft(storage,session.userId,kind)?.solicitacao_id===base.solicitacao_id);
  }
  add("Automações permanecem desligadas",await off());
  return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"POST HTTP real e ausência de contas/chaves no banco; descarte pelo helper usado nos formulários com armazenamento descartável. Não certifica fluxo completo após corrigir e salvar, outra aba ou navegador fechado. Sem pagamentos ou mensagens."});
 }catch{return Response.json({ok:false,erro:"Não foi possível concluir a conferência de rejeição.",total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes},{status:500})}
 finally{await cleanup()}
}
