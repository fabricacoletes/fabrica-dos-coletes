import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {deflateRawSync} from 'node:zlib';
import type {JogadorLista} from '@/lib/whatsapp-player-list-data';
const xml=(s:any)=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
function crc32(b:Buffer){let c=0xffffffff;for(const x of b){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
/** ZIP OOXML do modelo fornecido, sem dependências externas no servidor. */
function zip(entries:Record<string,Buffer>){
 const local:Buffer[]=[],central:Buffer[]=[];let offset=0;
 for(const [name,raw] of Object.entries(entries)){
  const n=Buffer.from(name),data=deflateRawSync(raw),crc=crc32(raw);
  const l=Buffer.alloc(30);l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt16LE(0x800,6);l.writeUInt16LE(8,8);l.writeUInt32LE(crc,14);l.writeUInt32LE(data.length,18);l.writeUInt32LE(raw.length,22);l.writeUInt16LE(n.length,26);
  local.push(l,n,data);
  const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x800,8);c.writeUInt16LE(8,10);c.writeUInt32LE(crc,16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(raw.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(offset,42);central.push(c,n);offset+=l.length+n.length+data.length;
 }
 const end=Buffer.alloc(22),cd=Buffer.concat(central);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(Object.keys(entries).length,8);end.writeUInt16LE(Object.keys(entries).length,10);end.writeUInt32LE(cd.length,12);end.writeUInt32LE(offset,16);
 return Buffer.concat([...local,cd,end]);
}
export function nomeArquivoLista(nome:string,numero:string){
 const clean=(s:string)=>s.replace(/[\x00-\x1f<>:"/\\|?*]/g,' ').replace(/\s+/g,' ').trim().slice(0,100);
 return (clean(nome)||'Cliente')+' - '+clean(numero)+'.xlsx';
}
export async function gerarListaJogadoresXlsx(args:{nome:string;numero:string;jogadores:JogadorLista[];atualizadoEm:string}){
 const original=JSON.parse(await readFile(path.join(process.cwd(),'assets/lista-jogadores-template.json'),'utf8')) as Record<string,string>;
 const entries:Record<string,Buffer>=Object.fromEntries(Object.entries(original).map(([k,v])=>[k,Buffer.from(v,'base64')]));
 let styles=entries['xl/styles.xml'].toString('utf8');
 const xf=styles.match(/<cellXfs count="(\d+)">/);if(!xf)throw Error('Modelo de planilha sem estilos.');
 const first=Number(xf[1]);
 const formats='<numFmt numFmtId="200" formatCode="dd/mm/yyyy"/><numFmt numFmtId="201" formatCode="hh:mm:ss"/><numFmt numFmtId="202" formatCode="dd/mm/yyyy hh:mm:ss"/>';
 if(/<numFmts count="(\d+)">/.test(styles))styles=styles.replace(/<numFmts count="(\d+)">/,(_:string,n:string)=>'<numFmts count="'+(Number(n)+3)+'">'+formats);
 else styles=styles.replace('<fonts','<numFmts count="3">'+formats+'</numFmts><fonts');
 styles=styles.replace(/<cellXfs count="\d+">/,'<cellXfs count="'+(first+4)+'">').replace('</cellXfs>',[200,201,202,49].map(id=>'<xf numFmtId="'+id+'" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>').join('')+'</cellXfs>');
 entries['xl/styles.xml']=Buffer.from(styles);
 const text=(ref:string,v:any,s=2)=>'<c r="'+ref+'" s="'+s+'" t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';
 const num=(ref:string,v:number,s=2)=>'<c r="'+ref+'" s="'+s+'"><v>'+v+'</v></c>';
 const excel=(iso:string)=>{const d=new Date(iso);if(!Number.isFinite(d.getTime()))throw Error('Data da lista inválida.');const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(d).map(p=>[p.type,p.value]));return Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute,+parts.second)/86400000+25569;};
 const updated=excel(args.atualizadoEm),rows:string[]=[];
 const metas=[text('H1','Cliente',1)+text('I1',args.nome),text('H2','Orçamento',1)+text('I2',args.numero),text('H3','Quantidade de itens',1)+num('I3',args.jogadores.length),text('H4','Última atualização',1)+num('I4',updated,first+2)];
 let sheet=entries['xl/worksheets/sheet1.xml'].toString('utf8');
 const header=sheet.match(/<row r="1"[^>]*>([\s\S]*?)<\/row>/)?.[1];if(!header)throw Error('Modelo sem cabeçalho.');
 rows.push('<row r="1">'+header+metas[0]+'</row>');
 for(let i=0;i<Math.max(3,args.jogadores.length);i++){
  const j=args.jogadores[i],r=i+2;let cells='';
  if(j){const dt=excel(j.atualizado_em);cells=num('A'+r,1)+num('B'+r,Math.floor(dt),first)+num('C'+r,dt-Math.floor(dt),first+1)+text('D'+r,j.nome)+text('E'+r,j.numero,first+3)+text('F'+r,j.tamanho);}
  rows.push('<row r="'+r+'" ht="22" customHeight="1">'+cells+(metas[i+1]||'')+'</row>');
 }
 sheet=sheet.replace(/<sheetData>[\s\S]*?<\/sheetData>/,'<sheetData>'+rows.join('')+'</sheetData>').replace(/<dimension[^>]*\/>/,'<dimension ref="A1:I'+Math.max(4,args.jogadores.length+1)+'"/>').replace(/<cols>[\s\S]*?<\/cols>/,'<cols><col min="1" max="1" width="9" customWidth="1"/><col min="2" max="3" width="14" customWidth="1"/><col min="4" max="4" width="30" customWidth="1"/><col min="5" max="6" width="14" customWidth="1"/><col min="7" max="7" width="3" customWidth="1"/><col min="8" max="8" width="25" customWidth="1"/><col min="9" max="9" width="28" customWidth="1"/></cols>');
 entries['xl/worksheets/sheet1.xml']=Buffer.from(sheet);
 return zip(entries);
}
