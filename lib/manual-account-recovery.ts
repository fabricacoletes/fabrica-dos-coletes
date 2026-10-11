export type ManualAccountDraft={descricao:string;valor:string;vencimento:string;observacoes:string;solicitacao_id:string;fornecedor_id?:string;cliente_id?:string;cliente_nome_manual?:string};
type StorageLike=Pick<Storage,"getItem"|"setItem"|"removeItem">;
type Kind="pagar"|"receber";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function storageKey(user:string,kind:Kind){if(!uuid.test(user))throw Error("Operador inválido.");return "fdc:manual-account:v1:"+user.toLowerCase()+":"+kind;}
function validDraft(value:unknown,kind:Kind):value is ManualAccountDraft {
 if(!value||typeof value!=="object"||Array.isArray(value))return false;
 const v=value as Record<string,unknown>;
 const fields=["descricao","valor","vencimento","observacoes","solicitacao_id",...(kind==="pagar"?["fornecedor_id"]:["cliente_id","cliente_nome_manual"])];
 return fields.every(f=>typeof v[f]==="string")&&uuid.test(v.solicitacao_id as string);
}
export function readManualAccountDraft(storage:StorageLike,user:string,kind:Kind):ManualAccountDraft|null {
 const raw=storage.getItem(storageKey(user,kind));if(raw===null)return null;
 const value:unknown=JSON.parse(raw);if(!validDraft(value,kind))throw Error("Cadastro pendente inválido.");return value;
}
export function saveManualAccountDraft(storage:StorageLike,user:string,kind:Kind,draft:ManualAccountDraft){
 if(!validDraft(draft,kind))throw Error("Cadastro pendente inválido.");
 const key=storageKey(user,kind),raw=JSON.stringify(draft);
 const pending=readManualAccountDraft(storage,user,kind);
 if(pending&&JSON.stringify(pending)!==raw)throw Error("Outro cadastro está pendente. Confira antes de substituir.");
 storage.setItem(key,raw);
 if(storage.getItem(key)!==raw)throw Error("Não foi possível preservar o cadastro.");
}
export function clearManualAccountDraft(storage:StorageLike,user:string,kind:Kind,expectedKey?:string){
 const pending=readManualAccountDraft(storage,user,kind);
 if(expectedKey&&pending&&pending.solicitacao_id!==expectedKey)throw Error("A confirmação pertence a outra tentativa.");
 const key=storageKey(user,kind);storage.removeItem(key);if(storage.getItem(key)!==null)throw Error("Não foi possível limpar o cadastro confirmado.");
}

// Only a validation rejection proves the attempted creation did not commit.
export function discardRejectedManualAccountDraft(storage:StorageLike,user:string,kind:Kind,status:number,expectedKey?:string){
 if(status!==400)return false;
 clearManualAccountDraft(storage,user,kind,expectedKey);return true;
}
