import Link from "next/link";
import { signOutAction } from "@/app/auth-actions";
import { NavLinks } from "@/components/nav-links";
import { Logo } from "@/components/ui";
import { requireAdminPage } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { getOrg } from "@/lib/org";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdminPage({ setupPage: true }); // each page applies the two step requirement itself
  const org = await getOrg(await getDb());
  return (
    <div className="min-h-screen md:grid md:grid-cols-[240px_1fr]">
      <aside className="border-b border-zinc-200 bg-white px-4 py-4 md:sticky md:top-0 md:flex md:h-screen md:flex-col md:border-r md:border-b-0 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mb-4 flex items-center gap-2.5 px-1 md:mb-8">
          <Logo />
          <div className="min-w-0">
            <p className="text-sm leading-tight font-semibold">AI Leak Guard</p>
            <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{org?.name}</p>
          </div>
        </div>
        <nav aria-label="Main">
          <NavLinks />
        </nav>
        <div className="mt-4 hidden border-t border-zinc-200 pt-4 md:mt-auto md:block dark:border-zinc-800">
          <Link href="/account" className="block truncate rounded px-1 text-xs text-zinc-500 hover:text-zinc-800 hover:underline dark:text-zinc-400 dark:hover:text-zinc-200" title="Your account and two step sign in">
            {admin.email}
          </Link>
          <form action={signOutAction}>
            <button type="submit" className="mt-2 w-full rounded-lg px-3 py-2 text-left text-sm text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800">
              Sign out
            </button>
          </form>
        </div>
      </aside>
      <main className="mx-auto w-full max-w-6xl px-4 py-8 md:px-8">{children}</main>
    </div>
  );
}
