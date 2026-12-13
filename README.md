# AI Leak Guard

Stops employees from leaking customer data, passwords, API keys and company code into ChatGPT, Claude, Gemini and other AI chatbots, without reading what they write.

A browser extension checks every paste, file upload and message on AI chat sites. Depending on company policy it swaps sensitive values for placeholders like `[CUSTOMER_1]`, warns, or blocks. The AI still gives a useful answer, and the real values are put back into that answer on the employee's own screen. A company dashboard shows which AI tools staff use and how many risky moments were caught, and holds the policy editor.

> Status: working, tested by hand on ChatGPT, Claude, Gemini and Microsoft Copilot in Microsoft Edge (December 2026) with the checklist in [extension/TESTING.md](extension/TESTING.md). The dashboard is live at **https://ai-leak-guard.vercel.app**; **[open the demo](https://ai-leak-guard.vercel.app/demo)** to click through it with made up data, no sign in needed ([privacy policy](https://ai-leak-guard.vercel.app/privacy)). The extension is packaged for the Microsoft Edge store; until it is listed, install it from source (below).

![The warning dialog on an AI chat page: a name, an email address, a phone number, a payment card and a street address were found in a paste](docs/store/screenshots/1-warning.png)

| Placeholders in the message | The real values back in the answer, on your screen only |
|---|---|
| ![The message box with placeholders like NAME_1 and CARD_1](docs/store/screenshots/2-placeholders.png) | ![The AI's answer with the real values highlighted](docs/store/screenshots/3-answer.png) |

## Why

People paste work into AI chatbots to get things done faster, often from personal accounts. Once a customer list, a database password or a piece of source code is pasted, the company has lost control of it, and IT usually never finds out. Samsung engineers pasting internal source code into ChatGPT in 2023 is the best known case. Enterprise tools for this exist, but they are priced for large companies; small and medium businesses mostly have nothing.

## How it works

```mermaid
flowchart LR
  subgraph Browser["Employee's browser"]
    P["Paste, upload or send<br/>on an AI site"] --> D["Detector<br/>(runs locally)"]
    D -->|nothing found| AI["AI site gets the text as is"]
    D -->|found| A{"Policy"}
    A -->|replace| R["[EMAIL_1] goes to the AI;<br/>real value kept in browser memory"]
    A -->|warn| W["Employee chooses"]
    A -->|block| B["Stopped"]
    R --> AI
    AI --> S["Answer shows real values again,<br/>on this screen only"]
  end
  D -. "report: site, kind of data, outcome<br/>(never the text)" .-> DB[("Company dashboard")]
  DB -. "policy" .-> A
```

1. **Detection happens in the browser.** Nothing the employee types is sent anywhere to be checked.
2. **Placeholders keep the AI useful.** `Reply to jane@acme.com about her refund` reaches the AI as `Reply to [EMAIL_1] about her refund`. The same value always gets the same placeholder, so the AI can tell people apart.
3. **Real values come back locally.** When the answer says `Hi [EMAIL_1]`, the extension shows `Hi jane@acme.com` with a soft highlight. The values live in the browser's memory only and are forgotten when it closes.
4. **Reports, not surveillance.** The dashboard learns *that* something happened (which AI site, "2 email addresses", what the employee chose). It never receives the text, the values, or a hash of them (a hash of a phone number can be reversed by trying every number).

## What it catches

| Kind | Examples | How false alarms are kept down |
|---|---|---|
| API keys and tokens | AWS, Google, GitHub, GitLab, Stripe, Slack, OpenAI, Anthropic, Groq, Hugging Face, npm, SendGrid, Shopify, Azure and more | Exact key formats; documentation example keys are ignored |
| Passwords and secrets | `DB_PASSWORD=...`, `"password": "..."`, "my password is ..." (English and Arabic) | Values that are code (`req.body.password`), types (`password: string`), env lookups or placeholders are skipped |
| Private keys, login tokens, connection strings | PEM and PuTTY keys, JWTs, `postgres://user:pass@host` | Placeholder passwords like `user:password@` are skipped |
| People's names | "Jane Cooper", "Dear Sarah", "Mr O'Neil", "ask Omar", Arabic names after a title, every value in a CSV "Name" column | Two layers: instant rules need evidence beyond a capital letter (a title, a greeting, words like customer or patient, a known first name plus a surname), and a small model running inside the browser catches names the rules miss. Words like Will, Grace and May are not flagged |
| Street addresses | "221B Baker Street, London NW1 6XE", "No. 12, Jalan Bukit Bintang, 55100 Kuala Lumpur", "14 rue de Rivoli", "Hauptstraße 5", PO boxes, Arabic street names with a number | Needs a house number, PO box, postcode or a word like "address" or "ship to", so "our London office" or "Baker Street" alone is not flagged. The city and postcode after the street go into the same placeholder. The browser model adds addresses written in ways the rules don't know |
| Personal data | Emails, phone numbers, passport numbers, national IDs (US SSN, UK NI, UAE Emirates ID, Saudi ID and Iqama, Malaysian MyKad) | Checksums (Luhn); bare numbers count only next to a context word like "iqama" or "phone", so timestamps and order numbers don't trigger |
| Financial data | Payment cards, IBANs | Luhn plus real card network prefixes; IBAN country length and check digits; published test cards ignored |
| Source code | Pastes that look like code | Line scoring that treats JSON, logs and stack traces as neutral; optional company code markers such as `@acme/` |
| Company terms | Customer names, project code names | Whole word matching in any script; set by the admin. Browsers receive them only as salted hashes, so the list itself never sits on employees' laptops |
| Secret files | `.env`, `id_rsa`, `*.pem`, `*.pfx` uploads | By file name |
| Documents | Everything above, inside PDF, Word, Excel and PowerPoint uploads (and text files) | The text is read in the browser before the upload leaves. A PDF or Office file can't be edited, so when something needs a placeholder a text copy is uploaded instead of the original. Files that can't be read (password protected, damaged, over 20 MB) are never let through silently |

False alarms are the reason staff switch tools like this off, so the design leans on validation over pattern matching, a sensitivity setting, an allowlist, and a "Report a false alarm" link in every warning. The dashboard counts those reports per kind of data so the admin can see where the policy is too strict.

## Features

**Browser extension (Chrome and Edge, Manifest V3)**
* Checks pastes, dropped files, file uploads and typed messages (Enter key or send button) on 15 AI chat sites.
* Three actions per kind of data: replace with placeholders, warn (the employee chooses), or block.
* Puts real values back into AI answers on screen, without changing the page structure the site relies on.
* Fails closed: if something goes wrong while handling a stopped paste, nothing is pasted.
* Works standalone with a built in policy, or connected to a company dashboard. IT can install and connect it on every company browser through Chrome enterprise policy.
* Settings page with a test area that shows what would be caught and what the AI would receive.

**Company dashboard (Next.js)**
* Overview: risky moments caught, kept safe versus sent anyway, caught per day, kinds of data, AI tools in use, teams, false alarms.
* Reports table and CSV export (metadata only).
* Policy editor with a live "try it" box that runs the same detector on the unsaved policy. Every save is a new version, and each report records which version was in force.
* Connect page with the enrollment key and the enterprise rollout settings.
* Several admins per company: invite links (they work once and expire in 7 days; the dashboard sends no email) and removing admins, who are signed out at once.
* Two step sign in with any authenticator app, 10 one time recovery codes, and "don't ask again on this browser for 30 days". A company setting can require it for every admin.
* Each admin can change their own password, which signs them out everywhere else.
* An activity log of what admins did: sign ins, policy saves, a replaced enrollment key, invites, removed admins and changes to sign in settings, with who and when.

## Security and privacy design

A review of the whole project from an attacker's point of view, with what was fixed and the risks that remain by design, is in [docs/security-review.md](docs/security-review.md).

* **Reports can't carry text.** The events API uses a strict schema: every field is an enum, number, uuid or hostname, and unknown fields are rejected. The database has no column that could hold prompt content.
* **Enrollment key, not cookies, for the extension API.** That is why it can allow any origin safely. The key can only read the policy and send reports; admins can replace it at any time.
* **Admin accounts:** scrypt password hashes, sessions stored as SHA256 hashes of random tokens, per IP rate limits and per account login backoff kept in the database (so every server instance shares the count, and keys are HMAC hashes rather than raw IPs or emails), a setup token required to create the first admin in production.
* **Two step sign in:** authenticator secrets encrypted with `AES-256-GCM` (`MFA_ENCRYPTION_KEY`), each code accepted once, recovery codes stored as hashes and accepted once, 5 code attempts per 5 minutes. After the password, a session only waits for the code and opens nothing; the code step issues a new token. Trusted browsers get a signed cookie tied to the admin's current two step setup, so turning it off and on again forgets every trusted browser. Any change to two step sign in signs the admin out everywhere else. The QR code is drawn on the server, never by a third party. When a company requires two step sign in, an admin without it can open only their account page, and every other page, action and API refuses them until it is set up.
* **Company terms as salted hashes:** the dashboard keeps the readable list for admins and sends browsers only `HMAC-SHA256(salt, term)` cut to 64 bits, with a random salt per company. The extension hashes each word and run of up to 8 words the same way (a small synchronous SHA-256 in the detector, checked against Node's crypto) and compares. Someone who opens the extension's storage can't read the list or compare it with another company's; someone who guesses a specific name can still test that guess, so this protects the list rather than every single name.
* **Pages:** a fresh Content Security Policy nonce per request, `frame-ancestors 'none'`, and no third party scripts.
* **Model inside the browser:** a 29 MB open source model ([bert small PII detection](https://huggingface.co/onnx-community/bert-small-pii-detection-ONNX), Apache 2.0) ships inside the extension with its WebAssembly runtime. It runs in a Web Worker in a hidden extension page. Nothing is downloaded at runtime and no text leaves the browser; the build pins the model version and checks its SHA256.
* **Documents read inside the browser:** Word, Excel and PowerPoint files are unpacked with the browser's own decompression, no library involved. PDFs are read with Mozilla's [PDF.js](https://mozilla.github.io/pdf.js/) (Apache 2.0) in the hidden extension page, so the AI sites never load it. A file's kind is decided from its first bytes, not its name, so a renamed document is still read.
* **Extension:** the warning dialog lives in a closed shadow root, so the AI site can't read or restyle it. Only the extension's own pages can connect or disconnect it.
* **Repository:** a git hook that runs before each commit (`.githooks/pre-commit`) blocks commits that contain env files or key shaped strings, and test fixtures build fake keys at runtime.

## Run it locally

Needs Node 22.

```bash
npm install
npm test                      # 221 tests: detector, model output mapping, document readers, extension background, dashboard on PGlite and through the real pg driver
npm run build:extension -- --dev
```

The first build downloads the model once (29 MB, pinned version, checksum verified) into `extension/models`, which git ignores. After that, building works offline.

**Try the extension without installing it:** `node extension/dev/serve.mjs` serves a fake AI chat at http://127.0.0.1:5174 that loads the real content script. Its buttons switch between policies.

**Install it in Chrome or Edge:** open `chrome://extensions`, turn on Developer mode, choose Load unpacked, and pick `extension/dist`.

**Dashboard:**

```bash
npm run dev -w @aileakguard/dashboard     # http://localhost:3000, first visit opens setup
node dashboard/scripts/demo-events.mjs --url http://localhost:3000 --key <enrollment key>
```

The dashboard keeps its data in a real PostgreSQL that runs inside the Node process ([PGlite](https://pglite.dev)), so there is nothing else to install. The demo script sends 30 days of made up reports through the real API and refuses any address other than localhost. If the dev server is stopped while that database is open, PGlite can't open it again; the dashboard then asks for a restart, moves the damaged folder aside on the next start and begins a fresh one.

## Deploy the dashboard

The same code runs on a hosted Postgres when `DATABASE_URL` is set. The steps below use [Neon](https://neon.tech) and [Vercel](https://vercel.com), both with free plans.

1. **Database:** create a Neon project and copy its **pooled** connection string (the host name contains `pooler`).
2. **Vercel project:** import this repository, set **Root Directory** to `dashboard`, and keep the framework as Next.js. `dashboard/vercel.json` sets the build command to `npm run build:vercel`, which brings the database schema up to date before building.
3. **Environment variables** (Production): `DATABASE_URL` (the Neon string), `AUTH_SECRET` (any long random value), and `SETUP_TOKEN` (another random value, needed once to create the first admin).
4. **Deploy**, open the site, and create the first admin on the setup page with the setup token.
5. **Connect the extension:** in its settings, enter the site's address and the enrollment key from the Connect browsers page.

To update the schema by hand: `DATABASE_URL=... npm run db:migrate -w dashboard` (add `-- --status` to only list what is missing). Migrations only add tables, columns and indexes, and two runs at once are safe. The dashboard refuses to start on a database that is behind, with a message saying which migrations are missing.

Every push runs the type checks, all tests and both builds on GitHub Actions (`.github/workflows/ci.yml`).

## Publish the extension

`npm run package -w @aileakguard/extension` builds the production extension and writes `extension/release/ai-leak-guard-<version>.zip`. It refuses to pack a development build, source maps or test pages, and lists every web address in the scripts (documentation links only; nothing is loaded at runtime). The store text, permission reasons and privacy answers are in [docs/store/listing.md](docs/store/listing.md), and `node extension/dev/shots.mjs` retakes the screenshots in [docs/store/screenshots](docs/store/screenshots).

## Project structure

```
packages/detector/   Detection engine, policy and placeholders. No dependencies; shared by both apps.
extension/           Manifest V3 extension: content script, background worker, popup, settings page.
  dev/               Fake AI chat page and a stand in for the chrome APIs, for local testing.
dashboard/           Next.js 16 dashboard: API for the extension, admin pages. PGlite locally, any Postgres (Neon) when deployed.
```

## Roadmap

* [x] Detection engine with validators and tests
* [x] Extension: paste, upload, send checks; replace, warn, block; answer restore
* [x] Dashboard: setup, sign in, overview, reports, CSV, policy editor, enrollment
* [x] Manual test on ChatGPT, Claude and Gemini (checklist in `extension/TESTING.md`)
* [x] People's names: rules plus a small open source model running in the browser
* [x] Street addresses: rules for English, Malay, European and Arabic formats, plus the browser model
* [x] Read PDF, Word, Excel and PowerPoint uploads before they leave
* [x] Hosted database (Neon), Vercel deploy guide, rate limits shared across server instances, CI on every push
* [x] Company terms sent to browsers as salted hashes instead of plain text
* [x] Admin two step sign in (optionally required for everyone), several admins per company, password change and an admin activity log
* [ ] Microsoft Edge store listing (package, listing text, screenshots and privacy policy ready; the Chrome Web Store is skipped for now because its developer account costs money)

## Limitations

* Names are found by rules and a small English focused model. Unusual names in very short fragments, and names in scripts other than Latin and Arabic, can be missed. Public figures are flagged like anyone else ("in the style of Emily Dickinson"); staff can report it as a false alarm, and admins can set names to Warn.
* Addresses need a house number, PO box or postcode (or a word like "address" before them), so a home described only by a street and city is not caught. Formats from other countries can be missed by the rules; the model covers many of them.
* Images, and scanned PDFs without a text layer, are not read (no OCR). Old binary Office formats (.doc, .xls, .ppt) are not read either; only their file names are checked.
* The extension runs on the AI sites listed in its manifest. A site added in the dashboard needs an extension update.
* A determined employee can still retype data by hand on another device. This tool is about the everyday accident, not a malicious insider.
