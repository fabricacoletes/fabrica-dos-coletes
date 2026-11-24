export type TipoDesconto="VALOR"|"PERCENTUAL";
const arredondar=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
export function calcularDescontoOrcamento(itens:any[],tipo:unknown="VALOR",valor:unknown=0){
 if(tipo!=="VALOR"&&tipo!=="PERCENTUAL")throw Error("Tipo de desconto inválido.");
 const entrada=Number(valor??0);
 if(!Number.isFinite(entrada)||entrada<0||entrada!==arredondar(entrada))throw Error("Informe um desconto válido, com até duas casas decimais.");
 let somaCentavos=0;
 const normalizados=itens.map(item=>{
  const quantidade=Number(item.quantidade),unitario=Number(item.valor_unitario),desconto=Number(item.desconto||0);
  if(!Number.isFinite(quantidade)||quantidade<=0)throw Error("Quantidade inválida.");
  if(!Number.isFinite(unitario)||unitario<0||unitario!==arredondar(unitario))throw Error("Informe um valor unitário válido, com até duas casas decimais.");
  if(!Number.isFinite(desconto)||desconto<0||desconto!==arredondar(desconto))throw Error("Informe um desconto do produto válido, com até duas casas decimais.");
  const subtotal=arredondar(Math.max(0,quantidade*unitario-desconto));
  if(!Number.isSafeInteger(Math.round(subtotal*100)))throw Error("Valor do produto inválido.");
  somaCentavos+=Math.round(subtotal*100);
  return {produto_id:item.produto_id||null,descricao:item.descricao||null,quantidade,valor_unitario:unitario,desconto,subtotal};
 });
 if(!Number.isSafeInteger(somaCentavos))throw Error("Subtotal inválido.");
 if(tipo==="PERCENTUAL"&&entrada>100)throw Error("O desconto percentual não pode ultrapassar 100%.");
 const descontoCentavos=tipo==="PERCENTUAL"?Math.round(somaCentavos*entrada/100):Math.round(entrada*100);
 if(!Number.isSafeInteger(descontoCentavos)||descontoCentavos>somaCentavos)throw Error("O desconto não pode superar o subtotal dos produtos.");
 return {itens:normalizados,subtotal:somaCentavos/100,desconto:descontoCentavos/100,total:(somaCentavos-descontoCentavos)/100,tipo:tipo as TipoDesconto,valor:entrada};
}

/** Converte descontos antigos dos itens para um único desconto, sem mudar o total. */
export function descontoParaEdicao(orcamento:any){
 const itens=orcamento.itens||[];
 const legado=itens.reduce((s:number,i:any)=>s+Math.min(Number(i.desconto||0),Number(i.quantidade||0)*Number(i.valor_unitario||0)),0);
 if(legado>0)return {desconto_tipo:"VALOR",desconto_valor:String(arredondar(legado+Number(orcamento.desconto_total||0)))};
 return {desconto_tipo:orcamento.desconto_tipo==="PERCENTUAL"?"PERCENTUAL":"VALOR",desconto_valor:String(orcamento.desconto_valor??orcamento.desconto_total??0)};
}
