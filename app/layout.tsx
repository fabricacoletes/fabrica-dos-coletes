import "./globals.css";
import "./tablet.css";

export const metadata = {
  title: "Fábrica dos Coletes",
  description: "Sistema de gestão da Fábrica dos Coletes",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}