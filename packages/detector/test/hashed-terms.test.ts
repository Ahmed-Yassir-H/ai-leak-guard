import { describe, expect, it } from "vitest";
import { defaultPolicy, detectHashedTerms, evaluate, hashCustomTerms, hmacSha256, normalizePolicy, sha256, toHex } from "../src";

const SALT = "0123456789abcdef0123456789abcdef";
const hex = (b: Uint8Array) => toHex(b);
const bytes = (s: string) => new TextEncoder().encode(s);

describe("SHA-256 and HMAC", () => {
  it("match the standard test vectors", () => {
    expect(hex(sha256(bytes("")))).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(hex(sha256(bytes("abc")))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(hex(sha256(bytes("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")))).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
    // RFC 4231, test case 2
    expect(hex(hmacSha256(bytes("Jefe"))(bytes("what do ya want for nothing?")))).toBe("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
  });

  // Web Crypto (in browsers and Node) is the reference here; the detector has no Node types.
  it("agree with Web Crypto on random inputs of every length around the block size", async () => {
    for (let len = 0; len < 200; len++) {
      const data = crypto.getRandomValues(new Uint8Array(len));
      expect(hex(sha256(data))).toBe(hex(new Uint8Array(await crypto.subtle.digest("SHA-256", data))));
      const key = crypto.getRandomValues(new Uint8Array(1 + (len % 90))); // keys shorter and longer than one block
      const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      expect(hex(hmacSha256(key)(data))).toBe(hex(new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, data))));
    }
  });
});

describe("company terms as hashes", () => {
  const terms = [
    { term: "Northwind Traders", label: "CUSTOMER" },
    { term: "Acme", label: "CUSTOMER" },
    { term: "Acme Corp", label: "CUSTOMER" },
    { term: "Project Falcon", label: "PROJECT" },
    { term: "AT&T", label: "PARTNER" },
    { term: "شركة النور", label: "CUSTOMER" },
  ];
  const hashed = hashCustomTerms(terms, SALT);
  const found = (text: string) => detectHashedTerms(text, hashed).map((f) => [f.value, f.label]);

  it("send no readable term", () => {
    const sent = JSON.stringify(hashed).toLowerCase();
    for (const t of ["northwind", "traders", "acme", "falcon", "النور"]) expect(sent).not.toContain(t);
    expect(hashed.entries.every((e) => /^[0-9a-f]{16}$/.test(e.h))).toBe(true);
  });

  it("find terms whatever the case, spacing or line break", () => {
    expect(found("Email NORTHWIND   traders today")).toEqual([["NORTHWIND   traders", "CUSTOMER"]]);
    expect(found("We met Northwind\nTraders.")).toEqual([["Northwind\nTraders", "CUSTOMER"]]);
    expect(found("project falcon is late")).toEqual([["project falcon", "PROJECT"]]);
  });

  it("prefer the longest term and keep whole words", () => {
    expect(found("Acme Corp and Acme")).toEqual([
      ["Acme Corp", "CUSTOMER"],
      ["Acme", "CUSTOMER"],
    ]);
    expect(found("Acmeville and acme_corp")).toEqual([]);
  });

  it("handle punctuation inside a term and other scripts", () => {
    expect(found("Call AT&T now")).toEqual([["AT&T", "PARTNER"]]);
    expect(found("عرض لشركة النور غدا")).toEqual([]); // "لشركة" is a different word
    expect(found("عرض شركة النور غدا")).toEqual([["شركة النور", "CUSTOMER"]]);
  });

  it("give different hashes under a different salt", () => {
    const other = hashCustomTerms(terms, "fedcba9876543210fedcba9876543210");
    expect(other.entries.map((e) => e.h)).not.toEqual(hashed.entries.map((e) => e.h));
    expect(detectHashedTerms("Northwind Traders", { ...other, salt: SALT })).toEqual([]);
  });

  it("travel inside the policy and are used by evaluate, with the readable list left empty", () => {
    const policy = normalizePolicy({ ...defaultPolicy(), customTerms: [], customTermHashes: hashed });
    expect(policy.customTermHashes?.entries).toHaveLength(terms.length);
    const ev = evaluate("Draft a reply to Northwind Traders about Project Falcon.", policy);
    expect(ev.findings.map((f) => f.label)).toEqual(["CUSTOMER", "PROJECT"]);
    expect(ev.decision).toBe("redact");
  });

  it("are dropped by normalizePolicy when malformed", () => {
    expect(normalizePolicy({ customTermHashes: { salt: "short", entries: hashed.entries } }).customTermHashes).toBeUndefined();
    const bad = normalizePolicy({ customTermHashes: { salt: SALT, entries: [{ h: "zz", label: "X", n: 1 }, { h: hashed.entries[0]!.h, label: "x y", n: 9 }] } });
    expect(bad.customTermHashes?.entries).toEqual([]);
  });

  it("check a megabyte of text quickly", () => {
    const many = hashCustomTerms(
      Array.from({ length: 300 }, (_, i) => ({ term: `Customer ${i} Holdings` })),
      SALT,
    );
    const text = "the quick brown fox jumps over the lazy dog, ".repeat(23_000); // about 1 MB, 207k words
    const onCi = Boolean((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CI);
    const started = performance.now();
    expect(detectHashedTerms(text, many)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(onCi ? 15_000 : 5000);
  });
});
