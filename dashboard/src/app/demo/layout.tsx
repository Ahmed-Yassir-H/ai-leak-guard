// The public demo: the real dashboard screens with made up data (lib/demo-data.ts).
// No sign in, no database, nothing saved.
import type { Metadata } from "next";
import Link from "next/link";
import { DEMO_LINKS, NavLinks } from "@/components/nav-links";
import { Logo } from "@/components/ui";
import { DEMO_COMPANY } from "@/lib/demo-data";

export const metadata: Metadata = { title: "Demo" };

const REPO = "https://github.com/Ahmed-Yassir-H/ai-leak-guard";

export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen md:grid md:grid-cols-[240px_1fr]">
      <aside className="border-b border-zinc-200 bg-white px-4 py-4 md:sticky md:top-0 md:flex md:h-screen md:flex-col md:border-r md:border-b-0 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mb-4 flex items-center gap-2.5 px-1 md:mb-8">
          <Logo />
          <div className="min-w-0">
            <p className="text-sm leading-tight font-semibold">AI Leak Guard</p>
            <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{DEMO_COMPANY} (demo)</p>
          </div>
        </div>
        <nav aria-label="Demo">
          <NavLinks links={DEMO_LINKS} exact={["/demo"]} />
        </nav>
        <div className="mt-4 hidden space-y-2 border-t border-zinc-200 pt-4 text-xs md:mt-auto md:block dark:border-zinc-800">
          <a href={REPO} className="block px-1 text-zinc-600 hover:underline dark:text-zinc-300">
            Code on GitHub
          </a>
          <Link href="/privacy" className="block px-1 text-zinc-600 hover:underline dark:text-zinc-300">
            Privacy policy
          </Link>
        </div>
      </aside>
      <main className="mx-auto w-full max-w-6xl px-4 py-8 md:px-8">
        <p className="mb-6 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-950 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-100">
          <strong>Live demo with made up data.</strong> This is the company dashboard of AI Leak Guard, a browser extension that keeps passwords, keys and
          customer data out of AI chatbots. {DEMO_COMPANY} and everything below is invented, and nothing you change here is saved. Try the{" "}
          <Link href="/demo/policy" className="font-medium underline">
            Try it box on the Policy page
          </Link>{" "}
          to see the checks the extension runs.
        </p>
        {children}
      </main>
    </div>
  );
}
