import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
import {readManualAccountDraft,saveManualAccountDraft,clearManualAccountDraft,discardRejectedManualAccountDraft} from "@/lib/manual-account-recovery";
import {randomUUID} from "crypto";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 if(!await getSession())return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou}),throws=(fn:()=>unknown)=>{try{fn();return false}catch{return true}};
 add("Automações desligadas antes dos contratos",await off());
 for(const kind of ["pagar","receber"] as const){
  const map=new Map<string,string>(),storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v)},removeItem:(k:string)=>{map.delete(k)}};
  const user=randomUUID(),other=randomUUID(),draft={descricao:"TESTE UI87",valor:"1.00",vencimento:"2028-02-29",observacoes:"TESTE UI87",solicitacao_id:randomUUID(),...(kind==="pagar"?{fornecedor_id:""}:{cliente_id:"",cliente_nome_manual:"TESTE UI87"})};
  const intact=()=>JSON.stringify(readManualAccountDraft(storage,user,kind))===JSON.stringify(draft);
  saveManualAccountDraft(storage,user,kind,draft);saveManualAccountDraft(storage,user,kind,draft);add(kind+" repetição idêntica preserva tentativa",intact());
  const next=randomUUID();add(kind+" chave diferente não sobrescreve pendência",throws(()=>saveManualAccountDraft(storage,user,kind,{...draft,solicitacao_id:next}))&&intact());
  add(kind+" dados diferentes na mesma chave são bloqueados",throws(()=>saveManualAccountDraft(storage,user,kind,{...draft,valor:"2.00"}))&&intact());
  add(kind+" confirmação antiga não apaga tentativa atual",throws(()=>clearManualAccountDraft(storage,user,kind,next))&&intact());
  add(kind+" rejeição antiga não apaga tentativa atual",throws(()=>discardRejectedManualAccountDraft(storage,user,kind,400,next))&&intact());
  saveManualAccountDraft(storage,other,kind,{...draft,solicitacao_id:next});add(kind+" operador diferente pode preservar sua tentativa",intact()&&readManualAccountDraft(storage,other,kind)?.solicitacao_id===next);
  clearManualAccountDraft(storage,user,kind,draft.solicitacao_id);add(kind+" confirmação própria limpa somente sua tentativa",readManualAccountDraft(storage,user,kind)===null&&readManualAccountDraft(storage,other,kind)?.solicitacao_id===next);
  map.set([...map.keys()][0],"{");add(kind+" conteúdo corrompido não pode ser sobrescrito",throws(()=>saveManualAccountDraft(storage,other,kind,draft))&&[...map.values()][0]==="{");
 }
 add("Automações permanecem desligadas",await off());return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Helper usado nos formulários, armazenamento descartável. Sem contas, pagamentos ou mensagens. Não certifica sincronização entre abas, troca real de operador ou navegador fechado."});
}
