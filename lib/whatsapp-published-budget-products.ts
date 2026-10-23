const normalizar=(v:any)=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/[^A-Z0-9]+/g," ").trim();
export function resolverItensPdfPublicado(dados:any,produtos:any[]){
 if(!Array.isArray(dados?.itens_orcamento)||!dados.itens_orcamento.length)throw Error("Orçamento sem itens confirmados.");
 const categorias:Record<string,RegExp>={COLETE:/^COLETE\b/,CAMISA:/^CAMISA\b/,SHORT:/^SHORT\b/,ABADA:/^ABADA\b/};
 const variacoes:Record<string,RegExp>={SEM_PERSONALIZACAO:/\bSEM PERSONALIZACAO\b/,PERSONALIZACAO:/\bCOLORIDO PERSONALIZACAO\b/,SUBLIMACAO_TOTAL:/\bSUBLIMACAO (?:COM ELASTICO )?TOTAL\b/};
 const itens=dados.itens_orcamento.map((i:any)=>{
  const categoria=categorias[i.categoria];
  if(!categoria||!Number.isSafeInteger(i.quantidade)||i.quantidade<=0||i.quantidade>100000)throw Error("Produto ou quantidade confirmados inválidos.");
  // Tamanhos especiais precisam de decomposição explícita, nunca do preço base por suposição.
  if(i.tamanhos&&/\b(XG|XGG|XXG|GGG|XXL|XXXL|INFANTIL|SOB MEDIDA)\b/.test(normalizar(i.tamanhos)))throw Error("Tamanhos especiais exigem conferência da composição do orçamento.");
  const padrao=["COLETE","CAMISA","SHORT"].includes(i.categoria);
  if(padrao&&i.variacao&&i.variacao!=="SUBLIMACAO_TOTAL")throw Error("ATENDIMENTO_VARIACAO: Produto fora do padrão de sublimação total.");
  const variacao=i.variacao||(padrao?"SUBLIMACAO_TOTAL":"");
  const encontrados=produtos.filter(p=>{
   const nome=normalizar(p.nome),tam=normalizar(p.tamanho);
   if(p.ativo!==true||p.uso_interno||p.automacao_ativa===false||!categoria.test(nome)||!/^UN(?:D)?$/.test(normalizar(p.unidade)))return false;
   if(tam&&!/^(TAM|TAMANHO)?\s*P AO GG$/.test(tam))return false;
   if(i.categoria!=="ABADA"){
    if(!["DUPLA_FACE","FACE_UNICA"].includes(i.modelo))return false;
    if(!(i.modelo==="DUPLA_FACE"?/\bDUPLA FACE\b/:i.categoria==="SHORT"?/\b(?:FACE UNICA|UNICA FACE|SIMPLES)\b/:/\b(?:FACE UNICA|UNICA FACE)\b/).test(nome))return false;
   }
   if(variacao&&(!variacoes[variacao]||!variacoes[variacao].test(nome)))return false;
   return true;
  });
  if(encontrados.length!==1)throw Error(encontrados.length?"Produto ambíguo no catálogo: informe a versão exata antes de gerar o PDF.":"Produto confirmado não localizado com segurança no catálogo.");
  const p=encontrados[0],preco=Number(p.preco),centavos=Math.round(preco*100);
  if(!Number.isFinite(preco)||preco<=0||Math.abs(preco*100-centavos)>0.000001||!Number.isSafeInteger(centavos*i.quantidade))throw Error("Preço cadastrado inválido.");
  return {produto_id:String(p.id),codigo:String(p.codigo),descricao:String(p.nome),quantidade:i.quantidade,valor_unitario:preco,desconto:0,subtotal:centavos*i.quantidade/100};
 });
 const totalCentavos=itens.reduce((s:number,i:any)=>s+Math.round(i.subtotal*100),0);
 if(!Number.isSafeInteger(totalCentavos))throw Error("Total do orçamento inválido.");
 return {itens,total:totalCentavos/100};
}
