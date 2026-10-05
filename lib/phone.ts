export function phoneDigits(value:string|null|undefined){
  return String(value??"").replace(/\D/g,"");
}

export function formatPhone(value:string|null|undefined){
  let digits=phoneDigits(value);
  if(!digits)return "";

  // Cadastros nacionais sem DDI recebem +55.
  if(digits.length<=11&&!digits.startsWith("55")){
    digits="55"+digits;
  }

  // Brasil: +55 DDD XXXXX-XXXX (celular) ou +55 DDD XXXX-XXXX (fixo).
  if(digits.startsWith("55")&&digits.length>=12){
    const ddi=digits.slice(0,2);
    const ddd=digits.slice(2,4);
    const local=digits.slice(4,13);
    if(local.length===9)return `+${ddi} ${ddd} ${local.slice(0,5)}-${local.slice(5)}`;
    if(local.length===8)return `+${ddi} ${ddd} ${local.slice(0,4)}-${local.slice(4)}`;
  }

  // Números internacionais já com DDI: preserva o DDI e melhora a leitura
  // sem tentar adivinhar regras locais específicas de cada país.
  if(digits.length>11){
    const ddiLen=digits.length>=13?2:3;
    const ddi=digits.slice(0,ddiLen);
    const resto=digits.slice(ddiLen);
    if(resto.length>=8){
      const ddd=resto.slice(0,Math.min(3,resto.length-8));
      const local=resto.slice(ddd.length);
      const split=Math.max(1,local.length-4);
      return `+${ddi}${ddd?" "+ddd:""} ${local.slice(0,split)}-${local.slice(split)}`;
    }
  }

  return "+"+digits;
}

export function formatPhoneInput(value:string|null|undefined){
  return formatPhone(value);
}
