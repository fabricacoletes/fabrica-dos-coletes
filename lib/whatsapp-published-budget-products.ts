const normalizar=(v:any)=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/[^A-Z0-9]+/g," ").trim();
export function resolverItensPdfPublicado(dados:any,produtos:any[]){
 if(!Array.isArray(dados?.itens_orcamento)||!dados.itens_orcamento.length)throw Error("Orçamento sem itens confirmados.");
 const categorias:Record<string,RegExp>={COLETE:/^COLETE\b/,CAMISA:/^CAMI(?:SA|SETA)\b/,SHORT:/^SHORT\b/,ABADA:/^ABADA\b/};
 const variacoes:Record<string,RegExp>={SEM_PERSONALIZACAO:/\bSEM PERSONALIZACAO\b/,PERSONALIZACAO:/\bCOLORIDO PERSONALIZACAO\b/,SUBLIMACAO_TOTAL:/\bSUBLIMACAO (?:COM ELASTICO )?TOTAL\b/};
 const adicionais=new Map<string,number>();
 const itens=dados.itens_orcamento.map((i:any)=>{
  const categoria=categorias[i.categoria];
  if(!categoria||!Number.isSafeInteger(i.quantidade)||i.quantidade<=0||i.quantidade>100000)throw Error("Produto ou quantidade confirmados inválidos.");
  if(i.categoria==="SHORT"&&i.quantidade<12)throw Error("Pedido novo de shorts abaixo do mínimo de 12 unidades; conferir com a equipe.");
  // Tamanhos especiais precisam de decomposição explícita, nunca do preço base por suposição.
  if(i.tamanhos&&/\b(XXG|GGG|XXL|XXXL|INFANTIL|SOB MEDIDA)\b/.test(normalizar(i.tamanhos)))throw Error("Tamanhos especiais exigem conferência da composição do orçamento.");
  const especiais=new Map<string,number>();
  if(/\b(XG|XGG)\b/.test(normalizar(i.tamanhos))){
   const partes=String(i.tamanhos||'').toUpperCase().trim().split(/\s*(?:,|;|\bE\b)\s*/).filter(Boolean);
   const vistos=new Set<string>();let total=0;
   for(const parte of partes){
    const m=parte.match(/^(\d+)\s*(?:UNIDADES?\s*)?(?:TAMANHO\s*)?(XGG|XG|GG|G|M|P)$/);
    if(!m||vistos.has(m[2])||Number(m[1])<=0)throw Error('Tamanhos especiais exigem quantidades explícitas por tamanho.');
    vistos.add(m[2]);total+=Number(m[1]);
    if(['XG','XGG'].includes(m[2]))especiais.set(m[2],Number(m[1]));
   }
   if(total!==i.quantidade)throw Error('Distribuição dos tamanhos não corresponde à quantidade confirmada.');
  }
  const padrao=["COLETE","CAMISA","SHORT"].includes(i.categoria);
  if(padrao&&i.variacao&&i.variacao!=="SUBLIMACAO_TOTAL")throw Error("ATENDIMENTO_VARIACAO: Produto fora do padrão de sublimação total.");
  const variacao=i.variacao||(padrao?"SUBLIMACAO_TOTAL":"");
  const encontrados=produtos.filter(p=>{
   const nome=normalizar(p.nome),tam=normalizar(p.tamanho);
   if(p.ativo!==true||p.uso_interno||p.automacao_ativa===false||!categoria.test(nome)||!/^UN(?:D)?$/.test(normalizar(p.unidade)))return false;
   if(i.categoria==="CAMISA"&&/MANGA LONGA/.test(nome)!==/MANGA LONGA/.test(normalizar(i.descricao||"")))return false;
   if(tam&&!/^(TAM|TAMANHO)?\s*P AO GG$/.test(tam))return false;
   if(i.categoria!=="ABADA"){
    if(!["DUPLA_FACE","FACE_UNICA"].includes(i.modelo))return false;
    if(!(i.modelo==="DUPLA_FACE"?/\bDUPLA FACE\b/:i.categoria==="SHORT"?/\b(?:FACE UNICA|UNICA FACE|SIMPLES)\b/:/\b(?:FACE UNICA|UNICA FACE)\b/).test(nome)&&!(i.categoria==="CAMISA"&&i.modelo==="FACE_UNICA"&&/MANGA LONGA/.test(nome)&&!/DUPLA FACE/.test(nome)))return false;
   }
   if(variacao&&(!variacoes[variacao]||!variacoes[variacao].test(nome)))return false;
   return true;
  });
  // Camisetas de manga longa têm um cadastro distinto. Nunca substituí-las
  // silenciosamente por camisas de manga curta, mesmo quando o modelo coincide.
  if(i.categoria==="CAMISA"&&/MANGA LONGA/.test(normalizar(i.descricao||""))){
   const mangaLonga=produtos.filter(p=>p.ativo===true&&!p.uso_interno&&p.automacao_ativa!==false
    &&/^CAMI(?:SA|SETA)\b/.test(normalizar(p.nome))&&/MANGA LONGA/.test(normalizar(p.nome)));
   if(mangaLonga.length!==1)throw Error("Camiseta de manga longa precisa de cadastro único e ativo para o orçamento.");
   if(encontrados.length!==1||String(encontrados[0].id)!==String(mangaLonga[0].id))
    throw Error("Camiseta manga longa não corresponde ao produto selecionado: conferir o cadastro antes do PDF.");
  }
  if(encontrados.length!==1)throw Error(encontrados.length?"Produto ambíguo no catálogo: informe a versão exata antes de gerar o PDF.":"Produto confirmado não localizado com segurança no catálogo.");
  const p=encontrados[0];
  if(especiais.size&&p.adicional_xg_xgg!==true)throw Error('Produto não autoriza acréscimos automáticos de tamanho.');
  for(const [tamanho,quantidade] of especiais)adicionais.set(tamanho,(adicionais.get(tamanho)||0)+quantidade);
  const preco=Number(p.preco),centavos=Math.round(preco*100);
  if(!Number.isFinite(preco)||preco<=0||Math.abs(preco*100-centavos)>0.000001||!Number.isSafeInteger(centavos*i.quantidade))throw Error("Preço cadastrado inválido.");
  return {produto_id:String(p.id),codigo:String(p.codigo),descricao:String(p.nome),quantidade:i.quantidade,valor_unitario:preco,desconto:0,subtotal:centavos*i.quantidade/100};
 });
 for(const [tamanho,quantidade] of adicionais){
  const candidatos=produtos.filter(p=>p.ativo===true&&p.automacao_ativa===true&&p.uso_interno===true&&normalizar(p.nome)==='ADICIONAL '+tamanho&&normalizar(p.tamanho)==='TAMANHO '+tamanho&&/^UN(?:D)?$/.test(normalizar(p.unidade)));
  if(candidatos.length!==1)throw Error('Adicional '+tamanho+' não localizado de forma única no cadastro.');
  const p=candidatos[0],preco=Number(p.preco),centavos=Math.round(preco*100);
  if(!Number.isFinite(preco)||preco<=0||Math.abs(preco*100-centavos)>0.000001||!Number.isSafeInteger(centavos*quantidade))throw Error('Preço do adicional de tamanho inválido.');
  itens.push({produto_id:String(p.id),codigo:String(p.codigo),descricao:String(p.nome),quantidade,valor_unitario:preco,desconto:0,subtotal:centavos*quantidade/100});
 }
 const totalCentavos=itens.reduce((s:number,i:any)=>s+Math.round(i.subtotal*100),0);
 if(!Number.isSafeInteger(totalCentavos))throw Error("Total do orçamento inválido.");
 return {itens,total:totalCentavos/100};
}

