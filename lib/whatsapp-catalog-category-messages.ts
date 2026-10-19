export const MENSAGENS_CATALOGO:Record<string,string>={
 CAMISA:"👕 *Nossas Camisas Esportivas*\n\nTrabalhamos com camisas *face única e dupla face*, personalizadas com as cores da equipe, nomes, números e escudos.\n\nSua equipe com identidade própria dentro e fora de campo! ⚽",
 COLETE:"🦺 *Nossos Coletes Esportivos*\n\nProduzimos coletes *face única e dupla face*, totalmente personalizados com as cores da sua equipe, nomes, números e escudos.\n\nTudo para deixar seu time com um visual exclusivo! ⚽",
 SHORT:"🩳 *Nossos Shorts Esportivos*\n\nProduzimos shorts *face única e dupla face*, com diversas opções de modelos e personalização de cores, nomes e números.\n\nVocê também pode combinar os shorts com camisas ou coletes e criar um uniforme completo para sua equipe! ⚽",
 ABADA:"🎉 *Nossos Abadás Personalizados*\n\nProduzimos abadás exclusivos para festas, blocos, eventos e grupos!\n\nPersonalizamos com suas cores, nomes, logomarcas e artes, criando um visual especial para seu evento."
};
const OPCOES="*Como deseja continuar?* 😊\n\nSolicitar um orçamento\nConhecer outros produtos\nTirar uma dúvida";
export function mensagemCatalogoAposFotos(categorias:string[],enviadas:number):string{
 if(enviadas<=0)return "Não consegui enviar as fotos desse catálogo agora. Posso ajudar com um orçamento, mostrar outra categoria ou tirar sua dúvida. 😊";
 const textos=categorias.map(c=>MENSAGENS_CATALOGO[c]).filter(Boolean);
 return (textos.length===1?textos[0]:"📸 *Nossos produtos personalizados*\n\nConfira alguns modelos de camisas, coletes, shorts e abadás produzidos para equipes, eventos e grupos. Podemos personalizar cores, nomes, números, escudos e artes! ⚽")+
 "\n\n"+OPCOES;
}
