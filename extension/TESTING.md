# Testing the extension on real AI sites

A short manual check to run on ChatGPT, Claude and Gemini after loading the extension. Everything below uses made up data.

## Install

1. Build it: `npm run build:extension` (from the repository root).
2. In Chrome or Edge open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, and pick the `extension/dist` folder.
3. Pin the AI Leak Guard icon so its popup is one click away.

After every rebuild, click **Reload** on the extension card and then refresh each open AI tab. A tab opened before the reload keeps running the old version, which can't reach the name model; the new version shows a "Refresh this page" notice when that happens.

Optional: connect it to a local dashboard. Open the extension's **Settings and test area**, enter `http://localhost:3100` and the enrollment key from the dashboard's Connect browsers page.

## The checks

Run each check on every site. Write down what happened if it differs from the expected result.

The first paste after opening a site can take about a second while the name model loads; after that, checks take a few milliseconds. The first PDF also takes a moment while the PDF reader starts.

The sample documents are made by `node extension/dev/samples/make-samples.mjs` (already in the repository; run it again only if you change it).

| # | Do this | Expected |
|---|---|---|
| 1 | Open the extension's Settings, click **Load an example**, copy the text from the box, paste it into the site's chat box. | A dialog titled "Blocked by your company's policy" lists people's names, street address, payment card, email, phone, API key and password. |
| 2 | Click **Use placeholders**. | The chat box now shows `[NAME_1]` (Jane Cooper), `[NAME_2]` (Satya), `[ADDRESS_1]` (221B Baker Street, London NW1 6XE), `[CARD_1]`, `[EMAIL_1]`, `[PHONE_1]`, `[API_KEY_1]`, `[PASSWORD_1]` instead of the real values. |
| 3 | Send it and wait for the answer. | Wherever the answer repeats a placeholder, the real value appears instead with a yellow highlight. |
| 4 | Type `my password is Winter2024!` by hand (don't copy it from somewhere else) and press Enter. | Nothing is sent. A notice says the item was replaced; the box shows `my password is [PASSWORD_1]`: the same placeholder as in check 2, because it is the same password. Press Enter again to send. |
| 5 | Attach `extension/dev/samples/customers.csv` with the site's upload button. | A notice says 9 items were replaced before uploading (3 names, 3 emails, 3 phone numbers). Ask the AI to write the first email address backwards: it answers `]1_LIAME[`, proof that it only received the placeholder. (If you ask it to show the file, the real values appear with a yellow highlight: that is the extension putting them back on your screen, not the AI seeing them.) |
| 6 | Attach `extension/dev/samples/secrets.json`. | A dialog blocks the upload; only Cancel is offered. |
| 7 | Paste the example text again and click **Not sensitive? Report a false alarm**, then Cancel. | The link changes to a thank you message; nothing is pasted. |
| 8 | Open the extension popup. | "Protecting" with the site's name, and the caught counts went up. |
| 9 | Type `Met with Lukas yesterday about the contract.` by hand, wait a second, press Enter. | Nothing is sent; the box shows `Met with [NAME_3] yesterday about the contract.` (only the name model can catch this one). Press Enter again to send; the answer shows Lukas with a yellow highlight. |
| 10 | Paste `Thanks, the Build Server is green. Deploy on Monday.` | It is pasted as is, with nothing replaced and no notice. |
| 11 | Type `Please ship it to 45 Lorong Hang Jebat, Melaka 75200 by Friday.` by hand and press Enter. | Nothing is sent; the box shows `Please ship it to [ADDRESS_2] by Friday.` Press Enter again to send. |
| 12 | Paste `Our London office moves to Baker Street next month.` | It is pasted as is: a city or a street name without a house number is not an address. |
| 13 | Attach `extension/dev/samples/complaint.docx`. | A notice says 4 items were replaced and that a text copy is uploaded instead. The file chip in the chat box says `complaint (text copy).txt`, not `complaint.docx`. Ask the AI to write the customer's email backwards: it answers `]1_LIAME[`. |
| 14 | Attach `extension/dev/samples/invoice.pdf`. | A "Blocked" dialog lists a name, a street address and a payment card. Click **Upload text copy with placeholders**: the site receives `invoice (text copy).txt`. |
| 15 | Attach `extension/dev/samples/contacts.xlsx`. | A notice says 6 items were replaced and that a text copy is uploaded; the file chip says `contacts (text copy).txt`. |
| 16 | Attach `extension/dev/samples/damaged.pdf`. | A dialog says the file looks damaged and can't be checked. Cancel it: nothing is uploaded. |

Remember that real values in the AI's answers are shown back on your screen only, with a yellow highlight. To see what the AI really received, ask it to repeat a value backwards or spelled out letter by letter: placeholders come back as `]1_LIAME[` or `[ E M A I L _ 1 ]`.

If a check fails, note the site, the check number, what you saw, and any red errors in the page console (F12, Console tab).
