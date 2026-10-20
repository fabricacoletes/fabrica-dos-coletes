export function camposPendentesOrcamento(dados:Record<string,any>){
 const item=Array.isArray(dados.itens_orcamento)?dados.itens_orcamento[0]||{}:{};
 return {
  nome:!String(dados.nome_cliente||"").trim(),
  produto:!String(item.descricao||dados.produto||"").trim(),
  modelo:!String(item.modelo||dados.modelo||"").trim(),
  quantidade:!(Number(item.quantidade||dados.quantidade)>0),
  tamanhosOpcionais:true
 };
}
