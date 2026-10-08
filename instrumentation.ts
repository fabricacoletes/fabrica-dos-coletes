export async function register(){
 if(process.env.NEXT_RUNTIME!=="nodejs")return;
 const {iniciarHomologacao}=await import("./lib/homologacao-init");
 await iniciarHomologacao();
 // Não iniciar scheduler, worker ou envio de WhatsApp na homologação.
}
