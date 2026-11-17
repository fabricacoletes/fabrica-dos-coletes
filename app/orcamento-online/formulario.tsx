'use client';
import {confirmarExclusao} from "@/components/ui/confirmar-exclusao";
import {useEffect,useRef,useState} from 'react';
import styles from './formulario.module.css';
type Produto={id:string;nome:string;categoria:string;minimo:number};
const categorias=[['CAMISA','Camisa'],['COLETE','Colete'],['SHORT','Short'],['ABADA','Abadá']];
export default function Formulario(){
 const [produtos,setProdutos]=useState<Produto[]>([]),[token,setToken]=useState(''),[erro,setErro]=useState(''),[busy,setBusy]=useState(false),[sucesso,setSucesso]=useState(false);
 const [itens,setItens]=useState([{id:'primeiro',categoria:'',produto_id:'',quantidade:''}]);
 const trava=useRef(false);
 const carregar=()=>{setErro('');fetch('/api/orcamento-online',{cache:'no-store'}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.erro);setProdutos(d.produtos);setToken(d.token);}).catch(e=>setErro(e.message||'Não foi possível carregar os produtos.'));};
 useEffect(carregar,[]);
 function editar(id:string,campo:string,valor:string){setItens(xs=>xs.map(x=>x.id===id?{...x,[campo]:valor,...(campo==='categoria'?{produto_id:'',quantidade:''}:{})}:x));}
 async function gerar(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();if(trava.current)return;trava.current=true;setBusy(true);setErro('');
  const dados=new FormData(e.currentTarget);
  try{
   const r=await fetch('/api/orcamento-online',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,nome:dados.get('nome'),sobrenome:dados.get('sobrenome'),equipe:dados.get('equipe'),telefone:dados.get('telefone'),itens:itens.map(i=>({produto_id:i.produto_id,quantidade:Number(i.quantidade)}))})});
   const d=await r.json();if(!r.ok)throw Error(d.erro);
   if(d.contatoNecessario&&d.url){setErro('Para concluir, toque em Enviar na conversa que será aberta.');window.location.assign(d.url);return;}
   if(!d.ok)throw Error(d.processando?'Sua solicitação está sendo processada. Aguarde antes de tentar novamente.':'Sua solicitação está em conferência. Fale com nossa equipe.');
   setSucesso(true);
  }catch(e:any){setErro(e.message||'Não foi possível concluir. Tente novamente.');}
  finally{trava.current=false;setBusy(false);}
 }
 if(sucesso)return <section className={styles.card} role="status"><h2>Orçamento gerado!</h2><p>Confira o WhatsApp informado.</p></section>;
 return <form onSubmit={gerar} className={styles.form}>
  <section className={styles.card}><h2>Seus dados</h2><div className={styles.duas}>
   <label>Nome *<input name="nome" autoComplete="given-name" required minLength={2} maxLength={60}/></label>
   <label>Sobrenome *<input name="sobrenome" autoComplete="family-name" required minLength={2} maxLength={100}/></label></div>
   <label>Nome do baba / equipe <span>(opcional)</span><input name="equipe" autoComplete="organization" maxLength={120}/></label>
   <label>WhatsApp com DDD<input name="telefone" type="tel" inputMode="tel" autoComplete="tel" placeholder="(71) 99999-9999" required maxLength={22}/></label>
  </section>
  <section className={styles.card}><h2>Produtos</h2><p className={styles.hint}>Para montar um kit, adicione cada produto separadamente.</p>
   {itens.map((item,index)=>{const p=produtos.find(p=>p.id===item.produto_id);return <fieldset className={styles.item} key={item.id} disabled={busy}><legend>Produto {index+1}</legend>
    <label>Categoria<select aria-label={'Categoria do produto '+(index+1)} required value={item.categoria} onChange={e=>editar(item.id,'categoria',e.target.value)}><option value="">Selecione</option>{categorias.map(([id,nome])=><option key={id} value={id}>{nome}</option>)}</select></label>
    <label>Modelo<select aria-label={'Modelo do produto '+(index+1)} required value={item.produto_id} disabled={!item.categoria||!token} onChange={e=>editar(item.id,'produto_id',e.target.value)}><option value="">Selecione o modelo</option>{produtos.filter(p=>p.categoria===item.categoria).map(p=><option key={p.id} value={p.id}>{p.nome}</option>)}</select></label>
    {item.categoria&&token&&!produtos.some(p=>p.categoria===item.categoria)&&<p role="status">Nenhum modelo disponível nesta categoria no momento.</p>}
    <label>Quantidade<input aria-label={'Quantidade do produto '+(index+1)} required type="number" inputMode="numeric" min={p?.minimo||1} max={10000} step={1} value={item.quantidade} onChange={e=>editar(item.id,'quantidade',e.target.value)}/></label>
    {p&&<p className={styles.hint}>Pedido mínimo deste modelo: {p.minimo} unidades.</p>}
    {itens.length>1&&<button className={styles.excluir} type="button" aria-label={'Excluir produto '+(index+1)} onClick={async()=>{if(await confirmarExclusao("Excluir este produto do orçamento?"))setItens(xs=>xs.filter(x=>x.id!==item.id));}} data-ui-action="delete">Excluir produto</button>}
   </fieldset>;})}
   <button type="button" className={styles.adicionar} disabled={busy||itens.length>=20} onClick={()=>setItens(xs=>[...xs,{id:crypto.randomUUID(),categoria:'',produto_id:'',quantidade:''}])} data-ui-action="add">+ Adicionar produto</button>
  </section>
  {erro&&<div role="alert" className={styles.erro}>{erro}{!token&&<button type="button" onClick={carregar} title={"Tentar carregar novamente"} data-ui-action="neutral">Tentar novamente</button>}</div>}
  <button className={styles.gerar} type="submit" disabled={busy||!token||!produtos.length} data-ui-action="neutral">{busy?'Gerando…':'Gerar orçamento'}</button>
 </form>;
}

