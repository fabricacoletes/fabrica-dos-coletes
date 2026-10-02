export type WhatsappFileKind = "PAGAMENTO" | "LAYOUT" | "OUTRO";

function normalize(v:string){
  return v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g,"")
    .toLowerCase()
    .trim();
}

export function detectarGatilhoPix(texto:string){
  const t=normalize(texto);
  const patterns=[
    "manda o pix",
    "me manda o pix",
    "qual o pix",
    "chave pix",
    "pix por favor",
    "manda a chave pix",
    "pode mandar o pix",
    "me passa o pix"
  ];
  return patterns.some(p=>t.includes(p));
}

export function classificarArquivoWhatsapp(args:{
  nomeArquivo?:string|null;
  legenda?:string|null;
  mimeType?:string|null;
}):{tipo:WhatsappFileKind;confianca:number;motivo:string}{
  const nome=normalize(args.nomeArquivo??"");
  const legenda=normalize(args.legenda??"");
  const texto=(nome+" "+legenda).trim();

  const pagamento=[
    "comprovante","pagamento","pix","transferencia","ted","deposito","receipt"
  ];
  const layout=[
    "layout","arte","logo","escudo","estampa","mockup","modelo","aprovacao"
  ];

  const pagScore=pagamento.filter(x=>texto.includes(x)).length;
  const layScore=layout.filter(x=>texto.includes(x)).length;

  if(pagScore>layScore && pagScore>0){
    return {tipo:"PAGAMENTO",confianca:pagScore>=2?96:82,motivo:"Nome/legenda indica comprovante ou pagamento."};
  }

  if(layScore>pagScore && layScore>0){
    return {tipo:"LAYOUT",confianca:layScore>=2?96:82,motivo:"Nome/legenda indica arte ou layout."};
  }

  const mime=(args.mimeType??"").toLowerCase();
  if(mime.includes("pdf") && texto.includes("comprov")){
    return {tipo:"PAGAMENTO",confianca:90,motivo:"PDF identificado como comprovante."};
  }

  return {tipo:"OUTRO",confianca:35,motivo:"Sem sinais suficientes para classificação automática segura."};
}
