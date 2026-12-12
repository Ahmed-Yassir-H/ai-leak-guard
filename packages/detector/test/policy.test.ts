import { describe, expect, it } from "vitest";
import {
  PlaceholderVault,
  checkFileName,
  defaultPolicy,
  evaluate,
  isProtectedSite,
  isScannableTextFile,
  maskValue,
  normalizePolicy,
  redact,
  restore,
  scan,
  siteName,
} from "../src";
import { fake, join } from "./helpers";

const JS_SNIPPET = `import { db } from "@acme/internal-db";

export async function chargeCustomer(id, amount) {
  const customer = await db.customers.find(id);
  if (!customer) {
    throw new Error("not found");
  }
  const total = amount * 1.06;
  await db.charges.insert({ id, total });
  return total;
}`;

describe("source code", () => {
  it("flags a block of code", () => {
    const [f] = scan(JS_SNIPPET, { minConfidence: 0.5 });
    expect(f?.detector).toBe("source_code");
  });
  it("ignores prose, short snippets and JSON data", () => {
    const prose = Array.from({ length: 10 }, (_, i) => `Point ${i}: we should review the quarterly numbers.`).join("\n");
    const json = JSON.stringify({ items: Array.from({ length: 10 }, (_, i) => ({ id: i, name: `n${i}` })) }, null, 2);
    expect(scan(prose, { minConfidence: 0.5 })).toEqual([]);
    expect(scan("const x = 1;\nconsole.log(x);", { minConfidence: 0.5 })).toEqual([]);
    expect(scan(json, { minConfidence: 0.5 }).filter((f) => f.detector === "source_code")).toEqual([]);
  });
  it("with code markers, only flags code containing a marker", () => {
    const other = JS_SNIPPET.replace("@acme/internal-db", "pg");
    expect(scan(other, { minConfidence: 0.5, codeMarkers: ["@acme/"] })).toEqual([]);
    const [f] = scan(JS_SNIPPET, { minConfidence: 0.5, codeMarkers: ["@acme/"] });
    expect(f?.detail).toContain("company code");
  });
});

describe("custom terms", () => {
  const terms = [
    { term: "Acme Corp", label: "customer" },
    { term: "Project Falcon", label: "PROJECT" },
    { term: "شركة النخيل", label: "CUSTOMER" },
  ];
  it("finds terms as whole words, ignoring case and spacing", () => {
    const fs = scan("Draft a reply to ACME  corp about project falcon for شركة النخيل", { customTerms: terms });
    expect(fs.map((f) => f.label)).toEqual(["CUSTOMER", "PROJECT", "CUSTOMER"]);
  });
  it("does not match inside other words", () => {
    expect(scan("Acme Corporation", { customTerms: [{ term: "Acme Corp", label: "CUSTOMER" }] })).toEqual([]);
  });
  it("hides a whole email address rather than just the company name inside it", () => {
    const fs = scan("mail jane@acmecorp.com", { customTerms: [{ term: "acmecorp", label: "CUSTOMER" }] });
    expect(fs.map((f) => f.detector)).toEqual(["email"]);
  });
});

describe("allowlist", () => {
  it("never flags allowlisted values, ignoring case and spacing", () => {
    expect(scan("Call +44 20 7946 0958 or support@acme.com", { allowlist: ["+442079460958", "SUPPORT@acme.com"] })).toEqual([]);
  });
});

describe("redact and restore", () => {
  it("swaps values for placeholders and puts them back", () => {
    const vault = new PlaceholderVault();
    const text = "Email jane@acme.com and john@acme.com, then jane@acme.com again.";
    const r = redact(text, scan(text), vault);
    expect(r.text).toBe("Email [EMAIL_1] and [EMAIL_2], then [EMAIL_1] again.");
    expect(restore("Sure, I emailed [EMAIL_2] and [EMAIL_1]. [PHONE_9] unknown.", vault)).toBe(
      "Sure, I emailed john@acme.com and jane@acme.com. [PHONE_9] unknown.",
    );
  });
  it("keeps numbering across pastes and survives a save and reload", () => {
    const vault = new PlaceholderVault();
    redact("a@b.co", scan("a@b.co"), vault);
    const reloaded = new PlaceholderVault(JSON.parse(JSON.stringify(vault)));
    expect(redact("c@d.co a@b.co", scan("c@d.co a@b.co"), reloaded).text).toBe("[EMAIL_2] [EMAIL_1]");
  });
  it("redacts only the value of a password assignment, keeping the key for context", () => {
    const vault = new PlaceholderVault();
    expect(redact("DB_PASSWORD=Sup3rS3cret!", scan("DB_PASSWORD=Sup3rS3cret!"), vault).text).toBe("DB_PASSWORD=[PASSWORD_1]");
  });
  it("keeps markdown formatting around a redacted password", () => {
    const vault = new PlaceholderVault();
    const text = "type `my password is Winter2024!` and press Enter";
    expect(redact(text, scan(text), vault).text).toBe("type `my password is [PASSWORD_1]` and press Enter");
  });
  it("leaves source code in place (it can't be replaced by a placeholder)", () => {
    const vault = new PlaceholderVault();
    expect(redact(JS_SNIPPET, scan(JS_SNIPPET), vault).text).toBe(JS_SNIPPET);
  });
  it("masks values for the warning dialog", () => {
    expect(maskValue("jane@acme.com")).toBe("ja•••••••••om");
    expect(maskValue("abc")).toBe("••••");
  });
});

describe("policy", () => {
  const key = join("gh", "p_", fake(36, 21));

  it("decides by the strictest action among findings", () => {
    const policy = defaultPolicy();
    expect(evaluate("nothing here", policy).decision).toBe("allow");
    expect(evaluate("mail jane@acme.com", policy).decision).toBe("redact");
    expect(evaluate(JS_SNIPPET, policy).decision).toBe("warn");
    policy.actions.api_key = "block";
    const e = evaluate(`token ${key} for jane@acme.com`, policy);
    expect(e.decision).toBe("block");
    expect(e.counts).toEqual({ api_key: 1, email: 1 });
    expect(e.canRedact).toBe(true);
  });

  it("can't offer redaction when a blocking finding is source code", () => {
    const policy = defaultPolicy();
    policy.actions.source_code = "block";
    expect(evaluate(JS_SNIPPET, policy).canRedact).toBe(false);
  });

  it("skips detectors that are off", () => {
    const policy = defaultPolicy();
    policy.actions.email = "off";
    expect(evaluate("mail jane@acme.com", policy).decision).toBe("allow");
  });

  it("normalizes untrusted input and falls back to defaults", () => {
    const p = normalizePolicy({
      version: 7,
      actions: { email: "block", phone: "explode", made_up: "off" },
      minConfidence: 5,
      customTerms: [{ term: "Acme", label: "client name!" }, { term: "x" }, "bad"],
      sites: ["https://chatgpt.com/c/123"],
      fileUploads: "maybe",
    });
    expect(p.version).toBe(7);
    expect(p.actions.email).toBe("block");
    expect(p.actions.phone).toBe("redact");
    expect(p.minConfidence).toBe(0.5);
    expect(p.customTerms).toEqual([{ term: "Acme", label: "CLIENT_NAME" }]);
    expect(p.sites).toEqual(["chatgpt.com"]);
    expect(p.fileUploads).toBe("scan");
    expect(normalizePolicy("nonsense")).toEqual(defaultPolicy());
  });

  it("matches protected sites and their subdomains", () => {
    const { sites } = defaultPolicy();
    expect(isProtectedSite("chatgpt.com", sites)).toBe(true);
    expect(isProtectedSite("www.perplexity.ai", sites)).toBe(true);
    expect(isProtectedSite("evilchatgpt.com", sites)).toBe(false);
    expect(siteName("www.perplexity.ai")).toBe("Perplexity");
  });
});

describe("files", () => {
  it("flags secret file names", () => {
    expect(checkFileName(".env.production")?.detector).toBe("secret_file");
    expect(checkFileName("C:\\keys\\server.pem")?.detail).toContain("server.pem");
    expect(checkFileName("id_ed25519.pub")).toBeNull();
    expect(checkFileName("report.pdf")).toBeNull();
  });
  it("knows which files can be read as text", () => {
    expect(isScannableTextFile("customers.csv")).toBe(true);
    expect(isScannableTextFile("main.py")).toBe(true);
    expect(isScannableTextFile("photo.jpg", "image/jpeg")).toBe(false);
  });
});

describe("speed", () => {
  it("scans a megabyte of awkward input quickly (no regex blowups)", () => {
    const chunks = [
      "a".repeat(200_000),
      "1".repeat(100_000),
      fake(200_000, 22, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"),
      "password=".repeat(20_000),
      "@".repeat(50_000) + "x.".repeat(50_000),
      join("-----BEGIN ", "RSA PRIVATE KEY----- ").repeat(5_000),
      Array.from({ length: 20_000 }, (_, i) => `const v${i} = f(${i});`).join("\n"),
      // Name rules: long runs of capitalized words, names, titles, Arabic, and a huge CSV.
      "Jane Cooper Smith ".repeat(30_000),
      "Abc ".repeat(100_000),
      "Mr Holt O'Neil McDonald bin Salman ".repeat(10_000),
      "السيد أحمد علي محمد ".repeat(20_000),
      "name,email\n" + "Jane Cooper,jane@x.test\n".repeat(20_000),
      // Address rules: numbers before long capitalized runs, endless city lists, street words.
      "12 Baker Hill Green Park Lane, London, Leeds, York, Bath ".repeat(10_000),
      "1 A B C D E F G H ".repeat(20_000),
      "No. 12, Jalan 3/4 SS 2/24 ".repeat(15_000),
      "address: ".repeat(30_000) + "5 Main",
      "شارع الملك فهد 1234، ".repeat(15_000),
      "Hauptstraße 5 ".repeat(30_000),
    ];
    // A runaway pattern takes tens of seconds (one once took 41 s), so the limit only has to
    // separate "fine" from "blown up". Shared CI machines are about 3x slower than a laptop.
    const onCi = Boolean((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CI);
    const limit = onCi ? 15_000 : 5000;
    const times = chunks.map((c) => {
      const started = performance.now();
      scan(c, { customTerms: [{ term: "Acme", label: "CUSTOMER" }] });
      return performance.now() - started;
    });
    const slowest = times.indexOf(Math.max(...times));
    const total = times.reduce((a, b) => a + b, 0);
    expect(total, `slowest input: #${slowest} (${Math.round(times[slowest]!)} ms)`).toBeLessThan(limit);
  });
});
