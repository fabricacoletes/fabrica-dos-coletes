export function normalizarNomeCadastro(valor:any){
  const limpo=String(valor??"")
    .normalize("NFC")
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\uFE0E\uFE0F\u200D]/gu,"")
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu," ")
    .replace(/\s+/g," ")
    .trim();

  if(!limpo)return "";

  return limpo
    .split(" ")
    .filter(Boolean)
    .map(parte=>/\p{N}/u.test(parte)?parte:parte.charAt(0).toLocaleUpperCase("pt-BR")+parte.slice(1).toLocaleLowerCase("pt-BR"))
    .join(" ");
}

export function nomeOuNull(valor:any){
  const normalizado=normalizarNomeCadastro(valor);
  return normalizado||null;
}

