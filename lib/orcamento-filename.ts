// Nome compartilhado entre download do PDF e envio pelo WhatsApp.
export function nomeArquivoOrcamento(orcamento:{numero:string|number;equipe_empresa?:string|null;cliente_equipe_empresa?:string|null;cliente_nome?:string|null}){
  const nome=String(orcamento.equipe_empresa||orcamento.cliente_equipe_empresa||orcamento.cliente_nome||"Sem nome")
    .normalize("NFC")
    .replace(/[\\/:*?"<>|\x00-\x1F]/g,"")
    .replace(/\s+/g," ").trim().slice(0,100);
  return "#"+String(orcamento.numero).replace(/[^0-9]/g,"")+" - "+nome+".pdf";
}
