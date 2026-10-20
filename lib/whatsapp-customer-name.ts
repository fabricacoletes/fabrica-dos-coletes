export function nomeCompletoConfirmado(dados:any):string|null{
 const valor=String(dados?.nome_cliente||dados?.nome_responsavel||"").trim().replace(/\s+/g," ");
 const partes=valor.split(" ").filter(Boolean);
 if(partes.length<2||valor.length>100||/[0-9@]/.test(valor))return null;
 if(/^(cliente|teste|sem nome|nao informado)/i.test(valor))return null;
 return valor;
}
export function personalizarTextoDoFluxo(texto:string,nome:string|null):string{
 const primeiro=String(nome||"").trim().split(" ")[0]||"";
 return String(texto||"").replace(/\{nome_cliente\}|\{primeiro_nome\}/g,primeiro);
}
