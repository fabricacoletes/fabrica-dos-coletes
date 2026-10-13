export const productIdValid=(value:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export function parseProductInput(value:unknown,editing=false){
 if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Dados do produto inválidos.");
 const b=value as Record<string,unknown>,keys=[...(editing?["versao"]:[]),"codigo","nome","tipo","tecido","publico","manga","tamanho","preco","unidade","ncm","cfop_padrao","cst_csosn","dados_fiscais","ativo"];
 if(Object.keys(b).some(key=>!keys.includes(key)))throw Error("Campo do produto desconhecido.");
 const text=(key:string,max=200)=>{
  const v=b[key];if(v===undefined||v===null)return null;
  if(typeof v!=="string"||v.length>max)throw Error("Texto inválido no campo "+key+".");
  return v.trim()||null;
 };
 const nome=text("nome"),codigo=text("codigo",4);
 if(!nome)throw Error("Nome do produto é obrigatório.");
 if((editing&&!codigo)||(codigo&&!/^[0-9]{4}$/.test(codigo)))throw Error("O código deve ter exatamente 4 números.");
 let versao:string|undefined;
 if(editing){if(typeof b.versao!=="string"||!/^[0-9a-f]{32}$/i.test(b.versao))throw Error("Versão do produto obrigatória e válida. Atualize a lista e reabra o formulário.");versao=b.versao.toLowerCase()}
 const ativo=b.ativo===undefined?true:b.ativo;if(typeof ativo!=="boolean")throw Error("Status do produto inválido.");
 const unidade=text("unidade",3)||"UN";if(!["UN","UND","M²"].includes(unidade))throw Error("Unidade do produto inválida.");
 let preco:number|null=null;
 if(b.preco!==undefined&&b.preco!==null&&b.preco!==""){
  const v=b.preco;
  if(typeof v!=="number"&&typeof v!=="string")throw Error("Preço inválido.");
  if(typeof v==="string"&&!/^\d+(?:\.\d{1,2})?$/.test(v.trim()))throw Error("Preço deve ter até duas casas decimais.");
  const n=Number(v),c=Math.round(n*100);
  if(!Number.isFinite(n)||n<0||!Number.isSafeInteger(c)||c>999999999999||n!==c/100)throw Error("Preço inválido ou fora do limite de centavos.");
  preco=c/100;
 }
 const dados=b.dados_fiscais??{};
 if(typeof dados!=="object"||Array.isArray(dados))throw Error("Dados fiscais inválidos.");
 return {provided:Object.keys(b),versao,codigo,nome,tipo:text("tipo"),tecido:text("tecido"),publico:text("publico"),manga:text("manga"),tamanho:text("tamanho"),preco,unidade,ncm:text("ncm",20),cfop_padrao:text("cfop_padrao",20),cst_csosn:text("cst_csosn",20),dados_fiscais:dados,ativo};
}
export function productValues(p:ReturnType<typeof parseProductInput>,codigo:string){
 return [codigo,p.nome,p.tipo,p.tecido,p.publico,p.manga,p.tamanho,p.preco,p.unidade,p.ncm,p.cfop_padrao,p.cst_csosn,p.dados_fiscais,p.ativo];
}

