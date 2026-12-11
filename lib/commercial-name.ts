export function normalizarNomeCadastro(valor:any){
  const limpo=String(valor??"")
    // Converte letras de largura cheia, matemáticas e outras variantes decorativas.
    .normalize("NFKC")
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\uFE0E\uFE0F\u200D]/gu,"")
    .replace(/[^\p{L}\p{M}\s]/gu," ")
    .replace(/\s+/g," ")
    .trim()
    .toLocaleLowerCase("pt-BR");

  if(!limpo)return "";

  return limpo
    .split(" ")
    .filter(Boolean)
    .map(parte=>parte.charAt(0).toLocaleUpperCase("pt-BR")+parte.slice(1))
    .join(" ");
}

export function nomeOuNull(valor:any){
  const normalizado=normalizarNomeCadastro(valor);
  return normalizado||null;
}
