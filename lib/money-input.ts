/** A apresentação é brasileira; o valor enviado às APIs mantém ponto decimal. */
export function formatarMoedaBR(valor:string|number|null|undefined){
 if(valor==null||valor==="")return "";
 const numero=Number(valor);
 return Number.isFinite(numero)?numero.toLocaleString("pt-BR",{style:"currency",currency:"BRL"}):"";
}
export function valorMonetarioDaDigitacao(texto:string){
 if(texto.includes("-"))return "";
 const digitos=texto.replace(/\D/g,"");
 if(!digitos)return "";
 const partes=digitos.padStart(3,"0");
 return partes.slice(0,-2).replace(/^0+(?=\d)/g,"")+"."+partes.slice(-2);
}
