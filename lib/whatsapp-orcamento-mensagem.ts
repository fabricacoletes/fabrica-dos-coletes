import { camposPendentesOrcamento } from "@/lib/whatsapp-orcamento-pendencias";

export function mensagemColetaDoFluxo(textoPublicado:string,dados:Record<string,any>){
 const pendentes=camposPendentesOrcamento(dados);
 const linhas=String(textoPublicado||"").replace(/\\n/g,"\n").split("\n");
 const porNumero=new Map<number,string>();
 for(const linha of linhas){
   const m=linha.trim().match(/^([1-5])(?:️⃣|[.)-])\s*(.*)$/u);
   if(m)porNumero.set(Number(m[1]),linha);
 }
 // Mapeamento é feito pelo texto do campo, não pela ordem:
 // no fluxo o modelo precede a quantidade.
 const falta=(linha:string)=>{
   const t=linha.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
   if(/nome|responsavel/.test(t))return pendentes.nome;
   if(/quantidade/.test(t))return pendentes.quantidade;
   if(/modelo|face unica|dupla face/.test(t))return pendentes.modelo;
   if(/produto|peca/.test(t))return pendentes.produto;
   if(/tamanho/.test(t))return false;
   return false;
 };
 const faltantes=[...porNumero.values()].filter(falta);
 if(!porNumero.size)return {ok:false,completo:false,texto:"",motivo:"Bloco sem perguntas numeradas reconhecidas."};
 if(!faltantes.length)return {ok:true,completo:true,texto:"",faltantes:0};
 const cabecalho=linhas.find(l=>/preparar seu or[çc]amento/i.test(l))||
   "Para preparar seu orçamento, preciso das seguintes informações:";
 const saudacao=String(dados.nome_cliente||"").trim().split(" ")[0];
 const abertura=saudacao?cabecalho.replace(/^Perfeito[!,.: ]*/i,"Perfeito, "+saudacao+"! 😊 "):cabecalho;
 return {ok:true,completo:false,texto:abertura+"\n\n"+faltantes.join("\n")+"\n\nPode me informar?",faltantes:faltantes.length};
}
