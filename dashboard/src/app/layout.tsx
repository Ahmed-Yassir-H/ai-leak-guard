import type { Metadata } from "next";
import { connection } from "next/server";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "AI Leak Guard", template: "%s · AI Leak Guard" },
  description: "See which AI tools your team uses and what sensitive data was kept out of them, without reading anyone's prompts.",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Every page renders per request, which the CSP nonce in src/proxy.ts needs.
  await connection();
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">{children}</body>
    </html>
  );
}
