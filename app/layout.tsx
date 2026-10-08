import "./globals.css";
export const metadata={title:"HOMOLOGAÇÃO — Fábrica dos Coletes",description:"Ambiente isolado e com dados fictícios"};
export default function RootLayout({children}:Readonly<{children:React.ReactNode}>){
 return <html lang="pt-BR"><body>
  <div style={{background:"#b91c1c",color:"white",fontWeight:800,textAlign:"center",padding:"8px 12px",position:"sticky",top:0,zIndex:99999}}>
   HOMOLOGAÇÃO — DADOS FICTÍCIOS · WHATSAPP DESLIGADO · NÃO É O SISTEMA REAL
  </div>
  {children}
 </body></html>;
}
