import {validarColetaPublicada} from "@/lib/whatsapp-published-budget-data";
import {nomeExplicitoNaMensagem} from "@/lib/whatsapp-customer-name";
const normal=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();
/** Só atende uma gramática integral, com evidência literal. Demais entradas seguem a interpretação existente. */
export function coletaSimplesExplicita(fontes:string[]){
 const vazio=()=>({valor:"",evidencia:""});
 let nome=vazio(),item:any=null;
 for(const fonte of fontes){
  const t=normal(fonte);
  if(/^(?:ola|oi|bom dia|boa tarde|boa noite|quero (?:um )?orcamento)[.!?]*$/.test(t))continue;
  const n=nomeExplicitoNaMensagem(fonte);
  if(n&&normal(fonte).replace(/[.!?]$/,"")===normal("Meu nome é "+n)){
   if(nome.valor&&normal(nome.valor)!==normal(n))return null;
   nome={valor:n,evidencia:n};continue;
  }
  const m=fonte.trim().match(/^(?:quero\s+)?(\d+)\s+(coletes?|camisas?|shorts?|abadás?|abadas?)(?:\s+(dupla face|face única|face unica|única face|unica face))?(?:\s+(?:tamanho|tam\.?)\s+(P|M|G|GG|XG|XGG))?[.!]?$/iu);
  if(!m)return null;
  const categoria=/^colete/.test(normal(m[2]))?"COLETE":/^camisa/.test(normal(m[2]))?"CAMISA":/^short/.test(normal(m[2]))?"SHORT":"ABADA";
  const proximo={produto:{valor:categoria,evidencia:m[2]},modelo:m[3]?{valor:normal(m[3])==="dupla face"?"DUPLA_FACE":"FACE_UNICA",evidencia:m[3]}:vazio(),variacao:vazio(),quantidade:{valor:Number(m[1]),evidencia:m[1]},tamanhos:m[4]?{valor:m[4],evidencia:m[4]}:vazio()};
  if(item&&JSON.stringify(item)!==JSON.stringify(proximo))return null;
  item=proximo;
 }
 if(!item&&!nome.valor)return null;
 return validarColetaPublicada({confianca:"ALTA",nome,equipe:vazio(),itens:item?[item]:[]},fontes);
}
export function categoriaCatalogoExplicita(texto:string){
 const t=normal(texto);
 if(!/\b(catalogo|conhecer|ver modelos|ver produtos)\b/.test(t)||/\b(orcamento|preco|comprar|reposicao)\b/.test(t))return null;
 const categorias=[["CAMISA",/\bcamisas?\b/],["COLETE",/\bcoletes?\b/],["SHORT",/\bshorts?\b/],["ABADA",/\babadas?\b/]] as const;
 const encontradas=categorias.filter(([,re])=>re.test(t));
 return encontradas.length===1?encontradas[0][0]:null;
}
