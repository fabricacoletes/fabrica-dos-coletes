export type ManualPaymentDraft={valor:string;observacao:string;solicitacao_id:string};
export type ManualPaymentKind="pagar"|"receber";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function key(userId:string,kind:ManualPaymentKind,accountId:string){
 if(!uuid.test(userId)||!uuid.test(accountId)||!["pagar","receber"].includes(kind))throw Error("Identificação inválida para recuperar a confirmação.");
 return `fdc:manual-payment:v1:${userId}:${kind}:${accountId}`;
}
export function readManualPaymentDraft(storage:Storage,userId:string,kind:ManualPaymentKind,accountId:string):ManualPaymentDraft|null{
 const raw=storage.getItem(key(userId,kind,accountId));if(raw===null)return null;
 let draft:unknown;try{draft=JSON.parse(raw)}catch{throw Error("Confirmação pendente inválida. Não envie outro lançamento antes de conferir a conta.")}
 const d=draft as ManualPaymentDraft;
 if(!d||typeof d.valor!=="string"||typeof d.observacao!=="string"||typeof d.solicitacao_id!=="string"||!uuid.test(d.solicitacao_id))throw Error("Confirmação pendente inválida. Confira a conta antes de continuar.");
 return {valor:d.valor,observacao:d.observacao,solicitacao_id:d.solicitacao_id};
}
export function saveManualPaymentDraft(storage:Storage,userId:string,kind:ManualPaymentKind,accountId:string,draft:ManualPaymentDraft){
 const k=key(userId,kind,accountId);storage.setItem(k,JSON.stringify(draft));
 const saved=readManualPaymentDraft(storage,userId,kind,accountId);
 if(!saved||JSON.stringify(saved)!==JSON.stringify(draft))throw Error("Não foi possível preservar a confirmação antes do envio.");
}
export function clearManualPaymentDraft(storage:Storage,userId:string,kind:ManualPaymentKind,accountId:string){
 const k=key(userId,kind,accountId);storage.removeItem(k);
 if(storage.getItem(k)!==null)throw Error("Confirmação recebida; não foi possível limpar a tentativa pendente.");
}
