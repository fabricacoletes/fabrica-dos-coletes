/** Only published, explicitly supplied choices become native WhatsApp buttons. */
export function montarBotoesWhatsapp(texto:string,opcoes?:string[]){
 if(!opcoes?.length||opcoes.length>3)return null;
 const titles=opcoes.map(v=>String(v).replace(/^\s*(?:[0-9]\uFE0F?\u20E3|\d+[.)-]?)\s*/,"").trim());
 if(titles.some(t=>!t||Array.from(t).length>20)||new Set(titles).size!==titles.length)return null;
 const suffix=opcoes.join("\n");
 // Preserve the published question; remove only the exact appended menu.
 if(!texto.trimEnd().endsWith("\n\n"+suffix))return null;
 const body=texto.trimEnd().slice(0,-suffix.length).trimEnd();
 if(!body||Array.from(body).length>1024)return null;
 return {type:"button",body:{text:body},action:{buttons:titles.map(title=>({type:"reply",reply:{id:title,title}}))}};
}

/** Interactive replies are ordinary customer choices for the existing flow. */
export function textoRespostaInterativa(message:any):string|null{
 if(message?.type==="interactive"){
  const reply=message.interactive?.button_reply||message.interactive?.list_reply;
  return typeof reply?.title==="string"&&reply.title.trim()?reply.title.trim():null;
 }
 if(message?.type==="button")return typeof message.button?.text==="string"?message.button.text:null;
 return null;
}
