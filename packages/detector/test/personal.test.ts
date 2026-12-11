import { describe, expect, it } from "vitest";
import { scan } from "../src";
import { withBadLuhn, withLuhn } from "./helpers";

const found = (text: string, opts = {}) => scan(text, { minConfidence: 0.5, ...opts });
const values = (text: string, opts = {}) => found(text, opts).map((f) => `${f.detector}:${f.value}`);

describe("email", () => {
  it("finds addresses", () => {
    expect(values("Contact jane.doe+billing@acme-corp.co.uk today")).toEqual(["email:jane.doe+billing@acme-corp.co.uk"]);
  });
  it("skips allowed domains, retina image names and git SSH addresses", () => {
    expect(values("mail ops@example.com or team@sub.example.com", { allowedEmailDomains: ["example.com"] })).toEqual([]);
    expect(values("logo@2x.png and git@github.com:org/repo.git")).toEqual([]);
  });
});

describe("phone numbers", () => {
  it.each(["+44 20 7946 0958", "+1 (415) 555-2671", "+60 12-345 6789", "+966 50 123 4567"])("finds %s", (n) => {
    expect(values(`call ${n} now`)).toEqual([`phone:${n}`]);
  });
  it("finds US formatted numbers", () => {
    expect(values("reach me at (555) 123-4567")).toEqual(["phone:(555) 123-4567"]);
  });
  it("finds local numbers next to a context word", () => {
    expect(values("Mobile: 012-345 6789")).toEqual(["phone:012-345 6789"]);
    expect(values("رقم الجوال 0501234567")).toEqual(["phone:0501234567"]);
  });
  it.each(["version 1.2.3.4", "date 2024-01-15", "order 12345678", "hotel 0123456789 rooms", "ratio 3.14159265"])(
    "does not flag %s",
    (text) => expect(values(text)).toEqual([]),
  );
});

describe("national IDs", () => {
  it("finds a US SSN but not impossible ones", () => {
    expect(values("SSN 123-45-6789")).toEqual(["national_id:123-45-6789"]);
    expect(values("000-12-3456 and 666-12-3456")).toEqual([]);
  });
  it("finds a UK National Insurance number", () => {
    expect(values("NI: AB 12 34 56 C")).toEqual(["national_id:AB 12 34 56 C"]);
  });
  it("finds a UAE Emirates ID only with a valid check digit", () => {
    const good = withLuhn("78419901234567");
    const bad = withBadLuhn("78419901234567");
    expect(values(`EID ${good}`)).toEqual([`national_id:${good}`]);
    expect(values(`EID ${bad}`)).toEqual([]);
  });
  it("finds a Saudi ID when an ID word is nearby, not a bare timestamp-like number", () => {
    const id = withLuhn("108765432");
    expect(values(`رقم الهوية: ${id}`)).toEqual([`national_id:${id}`]);
    expect(values(`National ID ${id}`)).toEqual([`national_id:${id}`]);
    expect(values(`"created": ${id}`)).toEqual([]);
  });
  it("finds a Malaysian MyKad number", () => {
    expect(values("IC: 900101-14-5678")).toEqual(["national_id:900101-14-5678"]);
    expect(values("ref 901301-14-5678")).toEqual([]); // month 13
  });
});

describe("passports", () => {
  it("finds a number after the word passport", () => {
    expect(values("Passport No: A1234567")).toEqual(["passport:A1234567"]);
    expect(values("رقم جواز السفر P12345678")).toEqual(["passport:P12345678"]);
  });
  it("ignores the word on its own", () => {
    expect(values("All passport holders must register")).toEqual([]);
  });
});

describe("payment cards and IBANs", () => {
  const visa = withLuhn("453201511283036");
  it("finds a valid card, grouped or not", () => {
    const grouped = visa.replace(/(\d{4})(?=\d)/g, "$1 ");
    expect(values(`card ${grouped}`)).toEqual([`credit_card:${grouped}`]);
    expect(values(`card ${visa}`)).toEqual([`credit_card:${visa}`]);
  });
  it("ignores numbers that fail the checksum or match no card network", () => {
    expect(values(`card ${withBadLuhn("453201511283036")}`)).toEqual([]);
    expect(values(`order ${withLuhn("999999999999999")}`)).toEqual([]);
  });
  it("treats published test cards as below the threshold", () => {
    expect(values("use 4242 4242 4242 4242 in test mode")).toEqual([]);
    expect(scan("4242 4242 4242 4242")[0]?.confidence).toBeLessThan(0.5);
  });
  it("finds valid IBANs and rejects a wrong check digit", () => {
    expect(values("pay GB82 WEST 1234 5698 7654 32")).toEqual(["iban:GB82 WEST 1234 5698 7654 32"]);
    expect(values("SA0380000000608010167519")).toEqual(["iban:SA0380000000608010167519"]);
    expect(values("GB83 WEST 1234 5698 7654 32")).toEqual([]);
  });
});
