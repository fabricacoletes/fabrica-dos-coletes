import {getSession} from "@/lib/auth";
import {db} from "@/lib/db";
import {financeiroUI71Isolado} from "@/lib/homologacao-financeiro-ui";
import {readManualAccountDraft,saveManualAccountDraft,clearManualAccountDraft} from "@/lib/manual-account-recovery";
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
  const map=new Map<string,string>(),storage={getItem:(key:string)=>map.get(key)??null,setItem:(key:string,value:string)=>{map.set(key,value)},removeItem:(key:string)=>{map.delete(key)}};
  const user=randomUUID(),other=randomUUID(),draft={descricao:"TESTE UI85",valor:"1.00",vencimento:"2028-02-29",observacoes:"TESTE UI85",solicitacao_id:randomUUID(),...(kind==="pagar"?{fornecedor_id:""}:{cliente_id:"",cliente_nome_manual:"TESTE UI85"})};
  add(kind+" ausência retorna nenhum cadastro",readManualAccountDraft(storage,user,kind)===null);
  saveManualAccountDraft(storage,user,kind,draft);add(kind+" restaura todos os campos e chave",JSON.stringify(readManualAccountDraft(storage,user,kind))===JSON.stringify(draft));
  add(kind+" outro operador não recupera tentativa",readManualAccountDraft(storage,other,kind)===null);
  add(kind+" outro tipo não recupera tentativa",readManualAccountDraft(storage,user,kind==="pagar"?"receber":"pagar")===null);
  add(kind+" operador inválido bloqueia acesso",throws(()=>readManualAccountDraft(storage,"invalido",kind)));
  add(kind+" chave inválida bloqueia gravação",throws(()=>saveManualAccountDraft(storage,user,kind,{...draft,solicitacao_id:"invalida"})));
  const key=[...map.keys()][0];map.set(key,"{");add(kind+" conteúdo corrompido não vira ausência",throws(()=>readManualAccountDraft(storage,user,kind)));map.clear();
  add(kind+" falha explícita de escrita é detectada",throws(()=>saveManualAccountDraft({...storage,setItem:()=>{throw Error("Falha fictícia")}},user,kind,draft)));
  add(kind+" perda silenciosa de escrita é detectada",throws(()=>saveManualAccountDraft({...storage,setItem:()=>{}},user,kind,draft)));
  add(kind+" falha de leitura não vira ausência",throws(()=>readManualAccountDraft({...storage,getItem:()=>{throw Error("Falha fictícia")}},user,kind)));
  saveManualAccountDraft(storage,user,kind,draft);add(kind+" falha de limpeza é detectada",throws(()=>clearManualAccountDraft({...storage,removeItem:()=>{}},user,kind)));
  clearManualAccountDraft(storage,user,kind);add(kind+" confirmação limpa a tentativa própria",readManualAccountDraft(storage,user,kind)===null);
 }
 add("Automações permanecem desligadas",await off());return Response.json({ok:testes.every(t=>t.passou),total:testes.length,aprovados:testes.filter(t=>t.passou).length,testes,limite:"Contratos do helper compartilhado com armazenamento descartável em memória. A recarga e navegação reais devem ser verificadas separadamente com UI84. Não grava contas, pagamentos ou mensagens; não certifica outras abas ou navegador fechado."});
}
