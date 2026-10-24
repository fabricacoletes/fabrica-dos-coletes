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

/** Usar somente na resposta ao bloco publicado que pede nome e sobrenome. */
export function apresentacaoNaBoasVindas(texto:string):{nome:string;intencao:string|null}|null{
 const raw=String(texto||"").trim().replace(/^(?:meu nome [ée]|me chamo|sou(?:\s+[oa])?)\s+/iu,"");
 const indice=raw.search(/[,;\n]|\s+(?:e\s+)?(?=(?:quero|gostaria|preciso|ver|falar)\b)/iu);
 const candidato=(indice<0?raw:raw.slice(0,indice)).trim().replace(/[.!]+$/,"").replace(/\s+e$/iu,"");
 const intencao=indice<0?null:raw.slice(indice).replace(/^[,;\s]+/,"").replace(/^e\s+/iu,"").trim();
 if(intencao&&!/^(?:quero|gostaria|preciso|ver|falar)\b/iu.test(intencao))return null;
 const normalizado=candidato.normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 if(!/^[\p{L} .’'\-]+$/u.test(candidato)||/\b(?:oi|ola|bom|dia|boa|tarde|noite|quero|preciso|gostaria|orcamento|colete|coletes|camisa|camisas|short|shorts|catalogo|atendente|ignore|execute|envie|teste|nao|sei|pode|gerar|fechar|pedido|valor|quanto|qual|como|sim|obrigado|obrigada|tudo|bem|fazer)\b/iu.test(normalizado))return null;
 const nome=nomeCompletoConfirmado({nome_cliente:candidato});
 return nome?{nome,intencao:intencao||null}:null;
}

