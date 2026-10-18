import {normalizar} from "@/lib/whatsapp-flow-decision-dryrun";
import {atendimentoHumanoDisponivel} from "@/lib/whatsapp-hours";
export const TEXTO_HORARIO=["Nós temos um atendimento automatizado 24 horas.","Nosso atendimento humanizado é de:","","Segunda a sexta, das *08:00 às 18:00*","Sábado, das *08:00 às 14:00*","Domingos, o atendimento humanizado fica indisponível.","","Para agilizar seu atendimento, me informe sua dúvida.","Assim que um consultor estiver online, você terá prioridade no atendimento."].join("\n");
export const TEXTO_CONSULTOR="Em breve um de nossos consultores irá te atender.";
export function respostaHorarioHumano(texto:string){
 const s=normalizar(texto);
 const horario=["horario de atendimento","qual o horario","voces estao abertos","que horas atendem"].some(x=>s.includes(x));
 const humano=["atendimento humano","falar com atendente","quero um atendente","falar com uma pessoa","falar com consultor"].some(x=>s.includes(x));
 if(!horario&&!humano)return null;
 const disponivel=atendimentoHumanoDisponivel(new Date(),{segSexInicio:"08:00",segSexFim:"18:00",sabInicio:"08:00",sabFim:"14:00",domingo:false});
 return {mensagem:horario||!disponivel?TEXTO_HORARIO:TEXTO_CONSULTOR,encaminhar:humano&&disponivel};
}
