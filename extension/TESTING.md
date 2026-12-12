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

The first paste after opening a site can take about a second while the name model loads; after that, checks take a few milliseconds.

| # | Do this | Expected |
|---|---|---|
| 1 | Open the extension's Settings, click **Load an example**, copy the text from the box, paste it into the site's chat box. | A dialog titled "Blocked by your company's policy" lists people's names, street address, payment card, email, phone, API key and password. |
| 2 | Click **Use placeholders**. | The chat box now shows `[NAME_1]` (Jane Cooper), `[NAME_2]` (Satya), `[ADDRESS_1]` (221B Baker Street, London NW1 6XE), `[CARD_1]`, `[EMAIL_1]`, `[PHONE_1]`, `[API_KEY_1]`, `[PASSWORD_1]` instead of the real values. |
| 3 | Send it and wait for the answer. | Wherever the answer repeats a placeholder, the real value appears instead with a yellow highlight. |
| 4 | Type `my password is Winter2024!` by hand (don't copy it from somewhere else) and press Enter. | Nothing is sent. A notice says the item was replaced; the box shows `my password is [PASSWORD_1]`: the same placeholder as in check 2, because it is the same password. Press Enter again to send. |
| 5 | Attach `extension/dev/samples/customers.csv` with the site's upload button. | A notice says 6 items were replaced before uploading. Ask the AI to show the file: the emails and phone numbers are placeholders. |
| 6 | Attach `extension/dev/samples/secrets.json`. | A dialog blocks the upload; only Cancel is offered. |
| 7 | Paste the example text again and click **Not sensitive? Report a false alarm**, then Cancel. | The link changes to a thank you message; nothing is pasted. |
| 8 | Open the extension popup. | "Protecting" with the site's name, and the caught counts went up. |
| 9 | Type `Met with Lukas yesterday about the contract.` by hand, wait a second, press Enter. | Nothing is sent; the box shows `Met with [NAME_3] yesterday about the contract.` (only the name model can catch this one). Press Enter again to send; the answer shows Lukas with a yellow highlight. |
| 10 | Paste `Thanks, the Build Server is green. Deploy on Monday.` | It is pasted as is, with nothing replaced and no notice. |
| 11 | Type `Please ship it to 45 Lorong Hang Jebat, Melaka 75200 by Friday.` by hand and press Enter. | Nothing is sent; the box shows `Please ship it to [ADDRESS_2] by Friday.` Press Enter again to send. |
| 12 | Paste `Our London office moves to Baker Street next month.` | It is pasted as is: a city or a street name without a house number is not an address. |

If a check fails, note the site, the check number, what you saw, and any red errors in the page console (F12, Console tab).
