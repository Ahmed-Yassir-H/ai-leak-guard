# Security review, December 2026

A review of the whole project (dashboard, extension and their APIs) from an attacker's point of view, done after the dashboard went live with a public demo. It lists what was checked, what was found and fixed, and the risks that remain by design.

## What was checked

| Area | What was looked at |
| --- | --- |
| Sign in | Password check timing, rate limits per address and per account, password hashing (scrypt) and rehashing |
| Two step sign in | Code reuse, brute force limits, recovery codes, turning it off, the "trust this browser" cookie, the company wide requirement |
| Sessions | Token storage (hash only), cookie flags, expiry, sign out everywhere after a security change |
| Admins | Invite links (hash only, single use, 7 days), accepting an invite, removing admins |
| First setup | The setup token, setup running only once |
| Extension API | Enrollment key check, body size limits, strict report validation, CORS, rate limits |
| CSV export | Admin only, same site only, formula injection |
| Headers | Content Security Policy with a nonce per request, framing, HSTS, MIME sniffing, referrer |
| Extension | Which messages a web page's content script may send, the placeholder vault, PDF reading, HTML built in pages |
| Dependencies | `npm audit` on all packages: no known vulnerabilities |

## Found and fixed

| # | Severity | Finding | Fix |
| --- | --- | --- | --- |
| 1 | Medium | The extension let every AI site's content script read the session storage that holds the real values replaced on **all** AI sites, and write to it. A compromised page process on one AI site could have read values redacted on another, or changed what placeholders turn back into. | Session storage is now readable by the extension only. A content script asks the background for its vault, and the background answers with the vault of the site the browser says the script runs on, whatever site the script names. The same applies when it asks to redact. Tests cover both. |
| 2 | Low | Two admins removing each other at the same moment could both pass the "at least one admin" check and leave the company with none. | The removal locks every admin row before counting. |
| 3 | Low | The setup token was compared with an ordinary string comparison, which can leak timing. | Constant time comparison of hashes. (Setup was already limited to 10 tries per 15 minutes per address.) |
| 4 | Low | Rate limits read the first entry of `x-forwarded-for`, which a visitor controls behind a proxy that only appends to it. Vercel overwrites the header, so the live site was not affected. | `x-real-ip` is read first. |
| 5 | Hardening | The session cookie had no `__Host-` prefix. | In production it is now `__Host-alg_admin`, so the browser accepts it only as Secure, for this exact host, on path `/`. Signs everyone out once. |
| 6 | Hardening | HSTS came only from Vercel. | The dashboard sends it itself in production, for copies hosted elsewhere. |

## Checked and fine

* Passwords: a wrong email and a wrong password take the same time; 20 tries per 15 minutes per address; per account backoff from 30 seconds to 15 minutes after 5 failures.
* Two step codes: each time step works once, even with two requests at the same moment (one conditional update); 5 tries per 5 minutes per admin; recovery codes are stored hashed and removed when used; turning two step off needs a current code.
* A session waiting for its code opens nothing, and a new token is issued after the code.
* Sessions, invite links and the enrollment key are stored only as hashes or compared in constant time.
* Every admin page, action and API checks the session in the database; the proxy's cookie check is only a shortcut.
* Server actions get Next.js's own origin check; the CSV export checks the origin itself.
* Report validation rejects unknown fields, so a modified extension has no field in which to send what someone typed.
* The extension's own pages are told apart from web pages by the sender address the browser sets, which a page can't fake.
* The two `innerHTML` uses in the extension insert fixed icons, never page or user text.
* PDF reading runs in the extension's offscreen page with font loading and WebAssembly turned off, on PDF.js 6.5.

## Remaining risks, by design

* **The enrollment key is shared by every browser of a company.** Anyone who has it can send made up reports or read the policy (company terms are hashes, see the README). The reports carry no content, so the worst case is misleading numbers. Replacing the key on the Connect page cuts off everyone holding the old one.
* **Rate limits on the extension endpoints are counted in each server instance's memory**, so on Vercel the real limit is per instance. Sign in, setup, invites and two step codes are counted in the database.
* **Per account backoff can be used to slow down one admin's sign in** (at most 15 minutes at a time). This is the usual trade against password guessing.
* **Hashed company terms** stop the list being read from an employee's browser, not someone testing a guess.
