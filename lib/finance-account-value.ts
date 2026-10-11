// Valores de contas são positivos, finitos e expressos em centavos inteiros.
export function financeAccountValue(input:unknown):number|null {
  if(typeof input!=="number"&&typeof input!=="string")return null;
  if(typeof input==="string"&&!/^\d+(?:\.\d{1,2})?$/.test(input.trim()))return null;
  const value=Number(input),cents=Math.round(value*100);
  // NUMERIC(12,2): limite do cadastro existente, em centavos.
  if(!Number.isFinite(value)||value<=0||!Number.isSafeInteger(cents)||cents>999999999999||Math.abs(value*100-cents)>1e-7)return null;
  return value;
}
