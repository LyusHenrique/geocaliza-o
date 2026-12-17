import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Onde estou ❤️",
  description: "Compartilhamento privado de localização.",
  robots: { index: false, follow: false }
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}