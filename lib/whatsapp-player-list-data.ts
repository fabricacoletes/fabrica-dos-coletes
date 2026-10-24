export type JogadorLista={nome:string;numero:string;tamanho:string;atualizado_em:string;mensagem_id:string};
const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,' ').trim();
const size=(s:string)=>/^(PP|P|M|G|GG|XG|XGG|XXG|XXGG|INFANTIL|SOB MEDIDA)$/i.test(s.trim())?s.trim().toUpperCase():null;
const nomeValido=(s:string)=>s.length>=2&&s.length<=100&&/^[\p{L}][\p{L}\p{N} .’'&-]*$/u.test(s)&&!/^\b(NOME|NUMERO|TAMANHO|TOTAL|QUANTIDADE|CLIENTE|QUERO|PRECISO|VOU|ORCAMENTO)\b/i.test(norm(s));
/** Gramáticas explícitas. Frases livres sem estrutura não viram jogador por suposição. */
export function extrairJogadoresTexto(texto:string){
 const rows:Array<{nome:string;numero?:string;tamanho?:string}>=[];
 let bloco:{nome:string;numero?:string;tamanho?:string}|null=null;
 const flush=()=>{if(bloco&&(bloco.numero!==undefined||bloco.tamanho!==undefined))rows.push(bloco);bloco=null;};
 for(const raw of String(texto||'').split(/\r?\n/).slice(0,2000)){
  const line=raw.trim().replace(/^[•*]\s*/,'').replace(/^\d+[.)]\s*/, '');
  let m=line.match(/^nome\s*:\s*(.+)$/i);
  if(m){flush();const nome=m[1].trim();if(nomeValido(nome))bloco={nome};continue;}
  m=line.match(/^(?:n[uú]mero|n[º°])\s*:\s*(\d{1,3})$/i);
  if(m&&bloco){bloco.numero=m[1];continue;}
  m=line.match(/^(?:tamanho|tam\.?)\s*:\s*(.+)$/i);
  if(m&&bloco&&size(m[1])){bloco.tamanho=size(m[1])!;continue;}
  if(!line)continue;
  flush();
  m=line.match(/^(.+?)\s+(?:tamanho|tam\.?)\s*:?\s*(PP|P|M|G|GG|XG|XGG|XXG|XXGG|INFANTIL|SOB MEDIDA)$/i);
  if(m&&nomeValido(m[1].trim())){rows.push({nome:m[1].trim(),tamanho:size(m[2])!});continue;}
  m=line.match(/^(.+?)\s+(?:n[uú]mero|n[º°])\s*:?\s*(\d{1,3})$/i);
  if(m&&nomeValido(m[1].trim())){rows.push({nome:m[1].trim(),numero:m[2]});continue;}
  m=line.match(/^(.+?)\s+(\d{1,3})\s+(PP|P|M|G|GG|XG|XGG|XXG|XXGG)$/i);
  if(m&&nomeValido(m[1].trim())){rows.push({nome:m[1].trim(),numero:m[2],tamanho:size(m[3])!});continue;}
  let parts=line.split(/\s*(?:\s[-–—]\s|\||;|,)\s*/).map(x=>x.trim()).filter(Boolean);
  if(parts.length===4&&/^\d+$/.test(parts[0]))parts=parts.slice(1);
  if(parts.length!==3||!nomeValido(parts[0]))continue;
  const [nome,a,b]=parts;
  if(/^\d{1,3}$/.test(a)&&size(b))rows.push({nome,numero:a,tamanho:size(b)!});
  else if(size(a)&&/^\d{1,3}$/.test(b))rows.push({nome,numero:b,tamanho:size(a)!});
 }
 flush();
 return rows;
}
export function consolidarJogadores(mensagens:Array<{id:string;texto:string;criado_em:string}>) {
 const jogadores=new Map<string,JogadorLista>();let ultimaMensagem='';
 for(const m of mensagens){const rows=extrairJogadoresTexto(m.texto);if(rows.length)ultimaMensagem=m.id;
  for(const r of rows){const key=norm(r.nome),old=jogadores.get(key);
   const numero=r.numero??old?.numero??'',tamanho=r.tamanho??old?.tamanho??'';
   if(old&&r.numero!==undefined&&r.tamanho!==undefined&&old.numero!==r.numero)throw Error('Jogadores com o mesmo nome e números diferentes: conferir a identificação completa.');
   if(old&&old.numero===numero&&old.tamanho===tamanho)continue;
   jogadores.set(key,{nome:r.nome,numero,tamanho,atualizado_em:m.criado_em,mensagem_id:m.id});
  }
 }
 return {jogadores:[...jogadores.values()],ultimaMensagem};
}

export function somenteListaJogadores(texto:string){
 const linhas=String(texto||'').split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
 return linhas.length>0&&extrairJogadoresTexto(texto).length>0&&linhas.every(l=>extrairJogadoresTexto(l).length>0||/^(?:nome|n[uú]mero|n[º°]|tamanho|tam\.?)\s*:/i.test(l)||/^nome\s*[|;,]\s*n[uú]mero\s*[|;,]\s*tamanho$/i.test(l));
}
