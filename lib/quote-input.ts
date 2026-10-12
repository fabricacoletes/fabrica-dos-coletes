export type QuoteLine={produto_id:string|null;descricao:string|null;quantidade:number;valor_unitario:number;desconto:number;subtotal:number};
export type QuoteInput={cliente_id:string;vendedor_id:string;equipe_empresa:string|null;origem:string;observacoes:string|null;prazo_dias_uteis:number|null;desconto_total:number;itens:QuoteLine[];total:number};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxCents=999999999999;
function object(value:unknown):value is Record<string,unknown>{return Boolean(value)&&typeof value==="object"&&!Array.isArray(value)}
function text(value:unknown,label:string):string|null{
 if(value===undefined||value===null)return null;
 if(typeof value!=="string")throw Error(label==="Observações"?"As observações devem ser texto.":label+" deve ser texto.");
 const limit=label==="Observações"?20000:label==="Descrição"?2000:200;
 if(value.length>limit)throw Error(label+" excede o limite de "+limit+" caracteres.");
 return value.trim()||null;
}
function numeric(value:unknown,label:string):number{
 const message=label+((label==="Quantidade")?" inválida.":" inválido.");
 if(typeof value!=="number"&&typeof value!=="string")throw Error(message);
 if(typeof value==="string"&&!/^\d+(?:\.\d+)?$/.test(value.trim()))throw Error(message);
 const n=Number(value);if(!Number.isFinite(n)||n<0)throw Error(message);return n;
}
function money(value:unknown,label:string):number{
 if(typeof value==="string"&&!/^\d+(?:\.\d{1,2})?$/.test(value.trim()))throw Error(label+" precisa ter no máximo duas casas decimais.");
 const n=numeric(value,label),cents=Math.round(n*100);
 if(!Number.isSafeInteger(cents)||cents>maxCents||n!==cents/100)throw Error(label+" precisa ter no máximo duas casas decimais.");
 return cents/100;
}
export function quoteLineSubtotal(quantidade:number,unitario:number,desconto:number){return Math.max(0,Math.round(quantidade*Math.round(unitario*100)-Math.round(desconto*100)))/100}
export function parseQuoteInput(input:unknown):QuoteInput{
 if(!object(input))throw Error("Dados do orçamento inválidos.");
 const cliente=text(input.cliente_id,"Cliente"),vendedor=text(input.vendedor_id,"Vendedor");
 if(!cliente||!uuid.test(cliente))throw Error("Selecione um cliente válido.");
 if(!vendedor||!uuid.test(vendedor))throw Error("Selecione um vendedor válido.");
 if(!Array.isArray(input.itens)||!input.itens.length)throw Error("Adicione pelo menos um produto.");
 if(input.itens.length>500)throw Error("O orçamento aceita no máximo 500 itens.");
 let totalCents=0;
 const itens=input.itens.map((value:unknown):QuoteLine=>{
  if(!object(value))throw Error("Item do orçamento inválido.");
  const produto=text(value.produto_id,"Produto"),descricao=text(value.descricao,"Descrição");
  if(produto&&!uuid.test(produto))throw Error("Produto inválido.");
  if(!produto&&!descricao)throw Error("Informe o produto ou uma descrição do item.");
  const quantidade=numeric(value.quantidade,"Quantidade");if(quantidade<=0||quantidade>Number.MAX_SAFE_INTEGER)throw Error("Quantidade inválida.");
  const valor_unitario=money(value.valor_unitario,"Valor unitário"),desconto=money(value.desconto===undefined?0:value.desconto,"Desconto");
  const subtotal=quoteLineSubtotal(quantidade,valor_unitario,desconto),cents=Math.round(subtotal*100);
  if(!Number.isSafeInteger(cents)||cents>maxCents)throw Error("Subtotal fora do limite do orçamento.");
  totalCents+=cents;if(!Number.isSafeInteger(totalCents)||totalCents>maxCents)throw Error("Total fora do limite do orçamento.");
  return {produto_id:produto,descricao,quantidade,valor_unitario,desconto,subtotal};
 });
 let prazo:number|null=null;
 if(input.prazo_dias_uteis!==undefined&&input.prazo_dias_uteis!==null&&input.prazo_dias_uteis!==""){
  const n=numeric(input.prazo_dias_uteis,"Prazo");if(!Number.isSafeInteger(n)||n>2147483647)throw Error("Prazo inválido.");prazo=n===0?null:n;
 }
 const desconto_total=money(input.desconto_total===undefined?0:input.desconto_total,"Desconto total"),discountCents=Math.round(desconto_total*100);
 if(discountCents>totalCents)throw Error("Desconto geral não pode superar o total dos itens.");
 return {cliente_id:cliente,vendedor_id:vendedor,equipe_empresa:text(input.equipe_empresa,"Equipe"),origem:text(input.origem,"Origem")||"SISTEMA",observacoes:text(input.observacoes,"Observações"),prazo_dias_uteis:prazo,desconto_total,itens,total:(totalCents-discountCents)/100};
}
