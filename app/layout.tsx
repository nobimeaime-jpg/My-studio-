import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "My Studio — Direction artistique", description: "Votre assistant intelligent de conception graphique. Analysez une référence, reproduisez son langage visuel et adaptez-le à votre projet." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="fr"><body>{children}</body></html>; }
