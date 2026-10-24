import CompanyLogo from '@/components/ui/CompanyLogo';
import styles from './formulario.module.css';
import Formulario from './formulario';
export const metadata={title:'Orçamento | Fábrica dos Coletes',robots:{index:false,follow:false}};
export default function OrcamentoOnline(){return <main style={{minHeight:'100dvh',background:'#f4f5f7',padding:'32px 16px',color:'#17202a'}}>
 <div style={{maxWidth:720,margin:'0 auto'}}>
  <header style={{textAlign:'center',marginBottom:28}}><div className={styles.logo} style={{width:150,margin:'0 auto 18px'}}><CompanyLogo className="quote-logo"/></div>
   <h1 style={{fontSize:28,margin:'0 0 8px'}}>Monte seu orçamento</h1><p style={{color:'#64748b',margin:0}}>Escolha os produtos e informe as quantidades.</p></header>
  <Formulario/>
 </div></main>;}
