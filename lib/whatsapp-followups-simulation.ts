export type FollowupSimulado={id:string;contexto:"ORCAMENTO"|"REPOSICAO";horas:number;ativo:boolean;texto:string};
export type EstadoFollowup={idadeHoras:number;contexto:"ORCAMENTO"|"REPOSICAO";respondeu:boolean;modoIA:boolean;ativo:boolean;aguardandoHumano:boolean;concluido:boolean;chaveGeral:boolean;fluxoAtivo:boolean;followupsAtivos:boolean;enviosAnteriores:string[]};
export function selecionarProximoFollowup(estado:EstadoFollowup,configuracoes:FollowupSimulado[]){
 if(!estado.chaveGeral||!estado.fluxoAtivo||!estado.followupsAtivos)return {proximo:null as string|null,motivo:"CHAVES_DESLIGADAS"};
 if(!estado.ativo||!estado.modoIA||estado.aguardandoHumano||estado.concluido)return {proximo:null as string|null,motivo:"CONVERSA_INELEGIVEL"};
 if(estado.respondeu)return {proximo:null as string|null,motivo:"CLIENTE_RESPONDEU"};
 const elegiveis=configuracoes.filter(f=>f.ativo&&f.contexto===estado.contexto&&Number.isFinite(f.horas)&&f.horas>0&&f.texto.trim()&&estado.idadeHoras>=f.horas).sort((a,b)=>a.horas-b.horas);
 const candidato=elegiveis.find(f=>!estado.enviosAnteriores.includes(f.id));
 return candidato?{proximo:candidato.id,motivo:"ELEGIVEL"}:{proximo:null as string|null,motivo:"SEM_FOLLOWUP_PENDENTE"};
}
export function executarCicloSimulado(estado:EstadoFollowup,configs:FollowupSimulado[]){
 const escolha=selecionarProximoFollowup(estado,configs);
 return {...escolha,novoEstado:escolha.proximo?{...estado,enviosAnteriores:[...estado.enviosAnteriores,escolha.proximo]}:estado,enviosSimulados:escolha.proximo?1:0};
}
