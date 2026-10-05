export function normalizarNomeCadastro(valor:any){
  return String(valor??"")
    .normalize("NFC")
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\uFE0E\uFE0F\u200D]/gu,"")
    .replace(/[\u0000-\u001F\u007F]/g," ")
    .replace(/\s+/g," ")
    .trim()
    .toLocaleUpperCase("pt-BR");
}

export function nomeOuNull(valor:any){
  const normalizado=normalizarNomeCadastro(valor);
  return normalizado||null;
}
