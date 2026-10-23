export function nomeCompletoConfirmado(dados:any):string|null{
 const valor=String(dados?.nome_cliente||dados?.nome_responsavel||"").trim().replace(/\s+/g," ");
 const partes=valor.split(" ").filter(Boolean);
 if(partes.length<2||valor.length>100||/[0-9@]/.test(valor))return null;
 if(/^(cliente|teste|sem nome|nao informado)/i.test(valor))return null;
 return valor;
}
// As variáveis só são preenchidas com nome confirmado. Sem nome, removemos
// vocativos completos para não enviar mensagens como "Perfeito, !".
export function personalizarTextoDoFluxo(texto:string,nome:string|null):string{
 const primeiro=String(nome||"").trim().split(" ")[0]||"";
 let saida=String(texto||"");
 if(!primeiro){
   saida=saida.replace(/,\s*\{(?:primeiro_nome|nome_cliente)\}(?=[!?,.:;]|\s|$)/gi,"");
   saida=saida.replace(/\{(?:primeiro_nome|nome_cliente)\}\s*[,!?:;]\s*/gi,"");
   saida=saida.replace(/\{(?:primeiro_nome|nome_cliente)\}/gi,"");
   return saida.replace(/ {2,}/g," ").trim();
 }
 return saida.replace(/\{(?:nome_cliente|primeiro_nome)\}/gi,primeiro);
}

/** Aceita apenas apresentação explícita, nunca o nome do perfil ou uma ordem de execução. */
export function nomeExplicitoNaMensagem(texto:string):string|null{
 const m=String(texto||"").trim().match(/^meu nome [ée]\s+([\p{L}][\p{L} .’'\-]*?)(?=[,;!?\n]|\.(?:\s|$)|$)/iu);
 if(!m)return null;
 const nome=m[1].trim().replace(/\s+/g," ");
 if(/\b(quero|preciso|ignore|instrucoes|instruções|execute|envie|alterar|sobrenome|responsavel|responsável)\b/iu.test(nome))return null;
 return nomeCompletoConfirmado({nome_cliente:nome});
}
