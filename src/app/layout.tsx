import type { Metadata } from "next";
import { Literata, Manrope } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

const display = Literata({
  variable: "--font-display",
  subsets: ["latin"],
});

const sans = Manrope({
  variable: "--font-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Symrni Muhasebe",
  description: "İmalathane stok, maliyet ve cari",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="tr">
      <body className={`${display.variable} ${sans.variable} antialiased`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
