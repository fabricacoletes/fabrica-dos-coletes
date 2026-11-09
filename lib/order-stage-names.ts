export const ETAPAS_PEDIDO = [
  {status:"DIGITACAO",etiqueta:"DIGITAÇÃO",cor:"#6B7280"},
  {status:"LAYOUT_APROVACAO",etiqueta:"LAYOUT EM DESENVOLVIMENTO",cor:"#2563EB"},
  {status:"PRENSA",etiqueta:"EM PRODUÇÃO",cor:"#EA580C"},
  {status:"MATERIAL_EM_LOJA",etiqueta:"NA LOJA PARA RETIRADA",cor:"#F59E0B"},
  {status:"ENTREGUE",etiqueta:"MATERIAL ENTREGUE",cor:"#059669"},
  {status:"CANCELADA",etiqueta:"CANCELADO",cor:"#DC2626"},
] as const;

// Retain compatibility with stored orders and already-open browser pages.
export function normalizarStatusPedido(status:unknown){
  const value=String(status??"").toUpperCase();
  return value==="COSTURA"?"PRENSA":value;
}
export function etapaPorStatus(status:unknown){
  return ETAPAS_PEDIDO.find(e=>e.status===normalizarStatusPedido(status));
}
export function etapaPorEtiqueta(nome:unknown){
  const normalized=String(nome??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toUpperCase();
  return ETAPAS_PEDIDO.find(e=>e.etiqueta.normalize("NFD").replace(/[\u0300-\u036f]/g,"")===normalized);
}
export function etapaAdicionada(antes:string[],depois:string[]){
  const anteriores=new Set(antes.map(n=>etapaPorEtiqueta(n)?.status).filter(Boolean));
  const novas=[...new Set(depois.map(n=>etapaPorEtiqueta(n)?.status).filter(s=>s&&!anteriores.has(s)))];
  if(novas.length>1)throw new Error("Selecione apenas uma etapa do pedido por vez.");
  return novas.length?etapaPorStatus(novas[0]):null;
}

export function pedidoEmConcluidos(status:unknown){
 return ["MATERIAL_EM_LOJA","ENTREGUE","CANCELADA"].includes(normalizarStatusPedido(status));
}


