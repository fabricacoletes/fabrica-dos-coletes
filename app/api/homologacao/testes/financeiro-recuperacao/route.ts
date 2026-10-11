import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
import {readManualPaymentDraft,saveManualPaymentDraft,clearManualPaymentDraft} from "@/lib/manual-payment-recovery";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function POST(){
 const session=await getSession();if(!session)return Response.json({ok:false,erro:"Não autorizado."},{status:401});
 if(!financeiroUI71Isolado())return Response.json({ok:false,erro:"Ambiente isolado obrigatório."},{status:403});
 const off=async()=>Boolean((await db.query("SELECT id FROM whatsapp_configuracao WHERE id=1 AND automacao_ativa=false AND fluxo_ia_ativo=false AND followups_ativos=false")).rowCount);
 if(!await off())return Response.json({ok:false,erro:"Automações devem permanecer desligadas."},{status:409});
 const testes:{nome:string;passou:boolean}[]=[];const add=(nome:string,passou:boolean)=>testes.push({nome,passou});
 const rejected=(fn:()=>unknown)=>{try{fn();return false}catch{return true}};
 // Armazenamento fictício descartável: nenhum rascunho real ou dado financeiro é lido.
 const entries=new Map<string,string>();
 const storage:Storage={get length(){return entries.size},key:i=>[...entries.keys()][i]??null,clear:()=>entries.clear(),getItem:k=>entries.get(k)??null,setItem:(k,v)=>{entries.set(k,v)},removeItem:k=>{entries.delete(k)}};
 const user="77000000-0000-4000-8000-000000000001",other="77000000-0000-4000-8000-000000000002",account="77000000-0000-4000-8000-000000000003",account2="77000000-0000-4000-8000-000000000004";
 const draft={valor:"0.30",observacao:"COMPROVANTE FICTÍCIO NÃO CONFIRMA BANCO",solicitacao_id:"77000000-0000-4000-8000-000000000005"};
 add("Automações desligadas antes dos contratos",await off());
 for(const kind of ["pagar","receber"] as const){
  add(kind+" ausência retorna vazio",readManualPaymentDraft(storage,user,kind,account)===null);
  saveManualPaymentDraft(storage,user,kind,account,draft);
  add(kind+" persistência conserva valor, observação e chave",JSON.stringify(readManualPaymentDraft(storage,user,kind,account))===JSON.stringify(draft));
  add(kind+" operador diferente não recupera tentativa",readManualPaymentDraft(storage,other,kind,account)===null);
  add(kind+" conta diferente não recupera tentativa",readManualPaymentDraft(storage,user,kind,account2)===null);
  add(kind+" UUID de operador inválido bloqueado",rejected(()=>readManualPaymentDraft(storage,"inválido",kind,account)));
  add(kind+" erro de escrita é propagado antes do envio",rejected(()=>saveManualPaymentDraft({...storage,setItem(){throw Error("Quota fictícia")}},user,kind,account,draft)));
  add(kind+" escrita silenciosamente perdida é rejeitada",rejected(()=>saveManualPaymentDraft({...storage,setItem(){}},user,kind,account2,draft)));
  clearManualPaymentDraft(storage,user,kind,account);
  add(kind+" confirmação remove somente o rascunho próprio",readManualPaymentDraft(storage,user,kind,account)===null&&entries.size===0);
 }
 saveManualPaymentDraft(storage,user,"pagar",account,draft);
 add("Pagar não é recuperado como Receber",readManualPaymentDraft(storage,user,"receber",account)===null);
 const k=storage.key(0)!;storage.setItem(k,"{quebrado");
 add("JSON corrompido bloqueia nova tentativa",rejected(()=>readManualPaymentDraft(storage,user,"pagar",account)));
 storage.setItem(k,JSON.stringify({...draft,solicitacao_id:"inválida"}));
 add("Chave corrompida bloqueia nova tentativa",rejected(()=>readManualPaymentDraft(storage,user,"pagar",account)));
 storage.clear();saveManualPaymentDraft(storage,user,"pagar",account,draft);saveManualPaymentDraft(storage,other,"pagar",account,draft);
 clearManualPaymentDraft(storage,user,"pagar",account);
 add("Limpeza de um operador preserva o outro",JSON.stringify(readManualPaymentDraft(storage,other,"pagar",account))===JSON.stringify(draft));
 add("Erro de leitura não vira tentativa vazia",rejected(()=>readManualPaymentDraft({...storage,getItem(){throw Error("Acesso fictício negado")}},user,"pagar",account)));
 add("Falha de limpeza não é tratada como confirmação limpa",rejected(()=>clearManualPaymentDraft({...storage,removeItem(){}},other,"pagar",account)));
 add("Automações desligadas após os contratos",await off());
 const aprovados=testes.filter(t=>t.passou).length;
 return Response.json({ok:aprovados===testes.length,total:testes.length,aprovados,testes,limite:"24 contratos da rotina de recuperação com armazenamento fictício descartável. A recarga e a troca de rota devem ser verificadas separadamente no navegador com a fixture 71. Nenhum pagamento, registro operacional ou mensagem externa nesta bateria."});
}
