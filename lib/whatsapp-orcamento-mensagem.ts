import { camposPendentesOrcamento } from "@/lib/whatsapp-orcamento-pendencias";

export function mensagemColetaDoFluxo(textoPublicado:string,dados:Record<string,any>){
 const p=camposPendentesOrcamento(dados);
 const perguntas=String(textoPublicado||"").replace(/\\n/g,"\n").split("\n")
   .filter(l=>/^[1-5]/.test(l.trim()));
 const faltam=[p.nome,p.produto,p.modelo,p.quantidade,false];
 const aPerguntar=perguntas.filter((_,i)=>faltam[i]);
 if(!aPerguntar.length)return {completo:true,texto:""};
 return {completo:false,texto:"Para preparar seu orçamento, preciso apenas destas informações:\n\n"+
   aPerguntar.join("\n")+"\n\nPode me informar?"};
}
