// The privacy policy for the extension and this dashboard. Public (no sign in),
// because the Chrome Web Store and Edge Add-ons link to it from the listing.
// Every statement here describes what the code does; change both together.
import type { Metadata } from "next";
import Link from "next/link";
import { AI_SITES } from "@aileakguard/detector";
import { Logo } from "@/components/ui";

export const metadata: Metadata = { title: "Privacy policy" };

const REPO = "https://github.com/Ahmed-Yassir-H/ai-leak-guard";
const UPDATED = "13 December 2026";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-base font-semibold">{title}</h2>
      <div className="mt-2 space-y-3 text-sm leading-6 text-zinc-700 dark:text-zinc-300">{children}</div>
    </section>
  );
}

export default function PrivacyPage() {
  const sites = [...new Set(Object.values(AI_SITES))].join(", ");
  return (
    <main className="mx-auto max-w-2xl px-5 py-12">
      <div className="flex items-center gap-3">
        <Logo className="size-10" />
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Privacy policy</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">AI Leak Guard browser extension and company dashboard. Last updated {UPDATED}.</p>
        </div>
      </div>

      <div className="mt-8 rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm leading-6 text-indigo-950 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-100">
        <strong>In short:</strong> AI Leak Guard checks what you paste, type, drop or upload on AI chat sites, inside your own browser. What you write never leaves
        your browser because of AI Leak Guard. If your company connects the extension to its dashboard, the dashboard learns only that something risky happened
        (which AI site, what kind of data, how many, what you chose), never the text itself.
      </div>

      <Section title="What the extension reads">
        <p>
          The extension only runs on these AI sites: {sites}. On those sites it reads the text you paste, drop or type into the chat box, and the files you attach
          (text files, PDF, Word, Excel and PowerPoint), to look for passwords, keys, payment cards, personal data, names, addresses and company code before they are
          sent. It also reads the AI&apos;s answers on your screen, so it can show you the real values in place of placeholders like [EMAIL_1].
        </p>
        <p>It does not run on any other website, and it does not read your browsing history, cookies, passwords saved in the browser or other tabs.</p>
      </Section>

      <Section title="Where the checks happen">
        <p>
          Every check runs inside your browser: pattern rules, plus a small open source language model that ships inside the extension. No text, file or part of one
          is sent to any server for checking, ours included. The extension does not download or run code from the internet.
        </p>
      </Section>

      <Section title="What the extension keeps on your device">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Its settings, the policy, and simple counters shown in its popup. A company&apos;s own list of sensitive terms (such as customer names) is kept only as
            salted hashes, so the list can&apos;t be read from the browser.
          </li>
          <li>A random install ID, used only to tell browsers apart in a company&apos;s reports.</li>
          <li>
            A table that pairs each placeholder with the real value it replaced, so answers can show the real value back to you. It lives in the browser&apos;s
            session memory and is deleted when the browser closes.
          </li>
        </ul>
        <p>Removing the extension deletes all of this.</p>
      </Section>

      <Section title="What it sends, and only when your company connects it">
        <p>
          On its own, the extension sends nothing anywhere. A company can connect it to its own AI Leak Guard dashboard (an employee enters the dashboard address and a
          key, or IT sets them centrally). Then it sends short reports to that dashboard, and only to it. Each report contains:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>the random install ID, the extension version and, if IT set one, a team name;</li>
          <li>the AI site&apos;s address (for example chatgpt.com) and the time;</li>
          <li>whether it was a paste, an upload or a message, what the policy decided, and what you chose (for example placeholders, cancel, or send anyway);</li>
          <li>how many items of each kind were found (for example &quot;2 email addresses&quot;), and the policy version.</li>
        </ul>
        <p>
          Reports never contain what you typed, pasted or uploaded, the values that were found, file names, or a hash of any of them. The dashboard rejects any report
          with fields beyond the list above.
        </p>
      </Section>

      <Section title="The company dashboard">
        <p>
          The dashboard stores its admins&apos; email addresses and password hashes, their sign in sessions, and, for admins who turn on two step sign in, an
          encrypted authenticator key and hashed recovery codes. It also stores the company&apos;s policy, the reports described above, and a log of what admins did
          in the dashboard (for example who saved the policy or invited an admin, and when).
          To slow down password guessing it counts sign in attempts per IP address and per account; those counters keep only keyed hashes, never the raw address or
          email, and expire within a day. It sets one cookie, for admins who are signed in, and uses no analytics or tracking.
        </p>
        <p>
          This demo dashboard runs on Vercel, with its database on Neon, in the United States. A company that runs its own copy of the dashboard is responsible for
          the reports it collects.
        </p>
      </Section>

      <Section title="Sharing">
        <p>No data is sold, used for advertising, or shared with anyone. Nothing about you is used to train AI models.</p>
      </Section>

      <Section title="Questions and requests">
        <p>
          AI Leak Guard is open source: the code that does everything described here is at{" "}
          <Link href={REPO} className="font-medium text-indigo-700 underline dark:text-indigo-300">
            github.com/Ahmed-Yassir-H/ai-leak-guard
          </Link>
          . For questions, or to ask for data held by this demo dashboard to be deleted, open an issue there.
        </p>
      </Section>
    </main>
  );
}
