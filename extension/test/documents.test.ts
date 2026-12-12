import { describe, expect, it } from "vitest";
import { defaultPolicy, evaluate } from "@aileakguard/detector";
import { officeText, sniffDocument } from "../src/shared/documents";
import { withLuhn } from "../../packages/detector/test/helpers";
// @ts-expect-error plain JavaScript test helper without types
import { makeDocx, makePdf, makePptx, makeXlsx, makeZip } from "../dev/samples/writers.mjs";

describe("recognizing documents by their content", () => {
  it("tells PDF, Word, Excel and PowerPoint apart, whatever the file is called", async () => {
    expect(sniffDocument(makePdf(["hello"]))).toBe("pdf");
    expect(sniffDocument(await makeDocx(["hello"]))).toBe("docx");
    expect(sniffDocument(await makeXlsx([["hello"]]))).toBe("xlsx");
    expect(sniffDocument(await makePptx([["hello"]]))).toBe("pptx");
  });

  it("ignores other files, including other zip archives", async () => {
    expect(sniffDocument(new TextEncoder().encode("just text"))).toBeNull();
    expect(sniffDocument(await makeZip({ "readme.txt": "hi" }))).toBeNull();
    expect(sniffDocument(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull(); // PNG
  });
});

describe("reading Office documents", () => {
  it("reads Word paragraphs and decodes XML characters", async () => {
    const docx = await makeDocx(["Customer: Jane Cooper", "Email jane.cooper@northwind.test & phone +44 20 7946 0958"]);
    expect(await officeText(docx, "docx")).toBe("Customer: Jane Cooper\nEmail jane.cooper@northwind.test & phone +44 20 7946 0958");
  });

  it("reads Excel sheets as CSV, so name columns and numbers stored as numbers are checked", async () => {
    const card = withLuhn("453201511283036");
    const xlsx = await makeXlsx([
      ["Name", "Card", "City"],
      ["Jane Cooper", Number(card), "London, UK"],
    ]);
    const text = await officeText(xlsx, "xlsx");
    expect(text).toBe(`Name,Card,City\nJane Cooper,${card},"London, UK"`);
    const ev = evaluate(text, defaultPolicy());
    expect(ev.findings.map((f) => f.label).sort()).toEqual(["CARD", "NAME"]);
  });

  it("reads PowerPoint slides in order", async () => {
    const pptx = await makePptx([["Q3 plan", "Owner: Mr Holt"], ["Ship to 9 Willow Way, Leeds LS1 4AP"]]);
    expect(await officeText(pptx, "pptx")).toBe("Q3 plan\nOwner: Mr Holt\n\nShip to 9 Willow Way, Leeds LS1 4AP");
  });

  it("refuses damaged archives instead of returning nothing", async () => {
    const docx = await makeDocx(["Customer: Jane Cooper"]);
    const broken = docx.slice(0, docx.length - 30); // cut off the zip's directory
    await expect(officeText(broken, "docx")).rejects.toThrow();
  });
});
