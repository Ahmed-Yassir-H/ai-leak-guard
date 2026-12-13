"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

type NavLink = { href: string; label: string; icon: string };

const LINKS: NavLink[] = [
  { href: "/overview", label: "Overview", icon: "M3 12h4l3-8 4 16 3-8h4" },
  { href: "/policy", label: "Policy", icon: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" },
  { href: "/events", label: "Reports", icon: "M4 6h16M4 12h16M4 18h10" },
  { href: "/admins", label: "Admins", icon: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" },
  { href: "/activity", label: "Activity", icon: "M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0" },
  { href: "/connect", label: "Connect browsers", icon: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" },
];

/** The public demo's menu: the same screens, filled with made up data. */
export const DEMO_LINKS: NavLink[] = [
  { href: "/demo", label: "Overview", icon: LINKS[0]!.icon },
  { href: "/demo/policy", label: "Policy", icon: LINKS[1]!.icon },
  { href: "/demo/reports", label: "Reports", icon: LINKS[2]!.icon },
];

export function NavLinks({ links = LINKS, exact = [] }: { links?: NavLink[]; exact?: string[] }) {
  const pathname = usePathname();
  return (
    <ul className="flex gap-1 overflow-x-auto md:flex-col">
      {links.map((l) => {
        // "exact" links (the demo's /demo) shouldn't light up for every page below them.
        const active = pathname === l.href || (!exact.includes(l.href) && pathname.startsWith(`${l.href}/`));
        return (
          <li key={l.href}>
            <Link
              href={l.href}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium ${
                active
                  ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                  : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              }`}
            >
              <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={l.icon} />
              </svg>
              {l.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
