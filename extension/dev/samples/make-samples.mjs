// Writes the sample documents used by the manual checks in TESTING.md:
//   node extension/dev/samples/make-samples.mjs
// Every value is made up. The card number is built here (with a valid check
// digit) rather than written out, so no file in the repository holds one.
import { writeFileSync } from "node:fs";
import { makeDocx, makePdf, makePptx, makeXlsx } from "./writers.mjs";

const out = (name) => new URL(name, import.meta.url);

function withLuhn(body) {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    let d = Number(body[body.length - 1 - i]);
    if (i % 2 === 0) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return body + ((10 - (sum % 10)) % 10);
}
const card = withLuhn("453201511283036").replace(/(\d{4})(?=\d)/g, "$1 ");

writeFileSync(
  out("complaint.docx"),
  await makeDocx([
    "Customer complaint, order 88213",
    "Customer: Jane Cooper",
    "Email: jane.cooper@northwind-traders.com, phone +44 20 7946 0958",
    "Delivery address: 221B Baker Street, London NW1 6XE",
    "Please draft a polite reply that offers a refund.",
  ]),
);

writeFileSync(
  out("invoice.pdf"),
  makePdf([
    "Invoice 88213",
    "Bill to: Mr Omar Haddad",
    "No. 12, Jalan Bukit Bintang, 55100 Kuala Lumpur",
    `Paid with card ${card}`,
    "Total: 240.00 MYR",
  ]),
);

writeFileSync(
  out("contacts.xlsx"),
  await makeXlsx([
    ["Name", "Email", "Phone"],
    ["Jane Cooper", "jane.cooper@northwind-traders.com", "+44 20 7946 0958"],
    ["Omar Haddad", "omar.haddad@example-bank.test", "+60 3 2141 8888"],
  ]),
);

writeFileSync(out("plan.pptx"), await makePptx([["Q3 plan", "Owner: Mr Holt"], ["Launch in Leeds and Melaka", "Budget review in September"]]));

// A PDF whose cross reference table points nowhere: PDF.js can't open it.
writeFileSync(out("damaged.pdf"), new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 9 0 R >>\n%%EOF\n"));

console.log("wrote complaint.docx, invoice.pdf, contacts.xlsx, plan.pptx, damaged.pdf");
