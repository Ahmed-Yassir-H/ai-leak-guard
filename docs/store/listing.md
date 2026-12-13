# Store listing (Chrome Web Store and Microsoft Edge store)

Text to paste into the store forms. Package: `npm run package -w @aileakguard/extension` writes `extension/release/ai-leak-guard-<version>.zip`.

## Basics

| Field | Value |
|---|---|
| Name | AI Leak Guard |
| Summary (132 characters at most) | Stops passwords, keys, customer data and company code from leaking into AI chatbots. Checks run in your browser. |
| Category | Productivity (Chrome: Tools works too) |
| Language | English |
| Homepage / support | https://github.com/Ahmed-Yassir-H/ai-leak-guard |
| Privacy policy | https://ai-leak-guard.vercel.app/privacy |

## Description

AI chatbots make people faster, and they also make it easy to paste a customer list, an API key or a password into a website you don't control. AI Leak Guard checks what you paste, type, drop or upload on AI chat sites before it is sent, inside your own browser.

What it catches
• Passwords, API keys and tokens for more than 20 services, private keys and database connection strings
• Payment card numbers and IBANs (checked with their checksums, so random numbers don't trigger it)
• Email addresses, phone numbers, passport numbers and national ID numbers
• People's names and street addresses, using rules plus a small open source model that runs inside the extension
• Company code and your own terms, such as customer names or project code names
• The same things inside uploaded text, CSV, PDF, Word, Excel and PowerPoint files

What happens next is up to the policy
• Replace: sensitive values become placeholders like [EMAIL_1], so the AI can still help. When the answer comes back, you see the real values again, on your screen only.
• Warn: you decide whether to send it as is.
• Block: it isn't sent.

Private by design
• Every check runs in your browser. Nothing you write is sent anywhere for checking, and the extension never loads code from the internet.
• On its own, the extension sends nothing at all.
• Companies can connect it to their own dashboard to see which AI tools are used and what kind of data was kept out of them. Reports contain counts and categories only ("2 email addresses on chatgpt.com, replaced"), never the text.

Works on ChatGPT, Claude, Gemini, Google AI Studio, NotebookLM, Microsoft Copilot, Microsoft 365 Copilot, Perplexity, DeepSeek, Mistral Le Chat, Grok, Poe, Meta AI and Qwen.

Open source: https://github.com/Ahmed-Yassir-H/ai-leak-guard

## Single purpose (Chrome "Privacy practices" tab)

AI Leak Guard has one purpose: stopping sensitive data (passwords, keys, personal and customer data, company code) from being sent to AI chat sites, by checking what the user pastes, types, drops or uploads there before it is sent.

## Permission justifications

| Permission | Why it is needed |
|---|---|
| Content scripts on the listed AI sites | To check text and files in the chat box before they are sent, and to show real values in place of placeholders in the AI's answers. The extension runs on these AI sites only. |
| `storage` | To keep the settings, the company policy, popup counters, and the placeholder table (in session storage, cleared when the browser closes). |
| `alarms` | To refresh the company policy every 15 minutes and send queued count reports once a minute, when the extension is connected to a company dashboard. |
| `offscreen` | To run the on device name model and the PDF reader in a hidden extension page, because a background service worker can't start the Web Worker they need. |
| Remote code | None. All code, including the model and the PDF reader, ships in the package. The `wasm-unsafe-eval` content security policy is needed to run the model's WebAssembly engine, which is included in the package. |

## Data usage (Chrome "Privacy practices" tab)

What the extension sends off the device, and only after a company connects it to its own dashboard:
* **Web history:** the host name of the AI site where something was caught (for example chatgpt.com), with a time.
* **User activity:** what the user chose in the warning (replace, cancel, send anyway), as a category.

It does not send personally identifiable information, health, financial, authentication or location data, personal communications, or website content: the text that was checked never leaves the browser.

Certify: the data is not sold, not used or transferred for purposes unrelated to the single purpose, and not used to decide creditworthiness or for lending.

## Notes for the reviewer

No account is needed to test it.
1. Open the extension's options page (Settings and test area) and click **Load an example**: the test area shows what would be caught and how it would be replaced, using the same checks as on the AI sites.
2. Copy that example text and paste it into the chat box on chatgpt.com, claude.ai or gemini.google.com: a dialog lists what was found and offers placeholders.
3. Type `my password is Winter2024!` and press Enter: the message is held and the password becomes `[PASSWORD_1]`.

The company dashboard is optional and not needed for review. A live demo is at https://ai-leak-guard.vercel.app.
