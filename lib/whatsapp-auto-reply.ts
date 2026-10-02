import { db } from "@/lib/db";
import { detectarGatilhoPix } from "@/lib/whatsapp-automation";
import { ensureWhatsappSchema } from "@/lib/ensure-whatsapp-schema";
import { ensureWhatsappAutomationSchema } from "@/lib/ensure-whatsapp-automation-schema";

export async function montarRespostaAutomatica(textoRecebido:string){
  await Promise.all([ensureWhatsappSchema(),ensureWhatsappAutomationSchema()]);

  if(!detectarGatilhoPix(textoRecebido))return null;

  const [template,config]=await Promise.all([
    db.query(`
      SELECT texto
      FROM whatsapp_respostas_automaticas
      WHERE codigo='PIX_DADOS' AND ativo=true
      LIMIT 1
    `),
    db.query(`
      SELECT pix_chave,pix_titular,pix_cnpj,pix_banco,pix_cnpj,pix_banco
      FROM whatsapp_configuracao
      WHERE id=1
    `)
  ]);

  const chave=String(config.rows[0]?.pix_chave??"").trim();
  const titular=String(config.rows[0]?.pix_titular??"").trim();

  const cnpj=String(config.rows[0]?.pix_cnpj??"").trim();
  const banco=String(config.rows[0]?.pix_banco??"").trim();

  const cnpj=String(config.rows[0]?.pix_cnpj??"").trim();
  const banco=String(config.rows[0]?.pix_banco??"").trim();

  if(!chave || !titular){
    return {
      codigo:"PIX_DADOS",
      pronta_para_envio:false,
      motivo:"Dados PIX ainda não configurados."
    };
  }

  const texto=String(template.rows[0]?.texto??"")
    .replaceAll("{chave_pix}",chave)
    .replaceAll("{titular_pix}",titular)
    .replaceAll("{cnpj_pix}",cnpj)
    .replaceAll("{banco_pix}",banco);

  return {
    codigo:"PIX_DADOS",
    pronta_para_envio:true,
    texto
  };
}
