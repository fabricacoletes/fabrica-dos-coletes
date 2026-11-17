import "./globals.css";
import "./tablet.css";
import "./ui-controls.css";
import {getSession} from "@/lib/auth";
import {themeBootstrapScript} from "@/lib/theme-bootstrap";

export const metadata = {
  title: "Fábrica dos Coletes",
  description: "Sistema de gestão da Fábrica dos Coletes",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const session=await getSession();
  return <html lang="pt-BR" data-theme-user={session?.userId} suppressHydrationWarning>
    <head><script id="fdc-theme-bootstrap" dangerouslySetInnerHTML={{__html:themeBootstrapScript(session?.userId??null)}}/></head>
    <body>{children}</body>
  </html>;
}

