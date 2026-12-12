import { describe, expect, it } from "vitest";
import { PlaceholderVault, defaultPolicy, evaluate, redact, scan } from "../src";

const names = (text: string) => scan(text, { minConfidence: 0.5 }).filter((f) => f.detector === "person_name").map((f) => f.value);

describe("names found by rules", () => {
  it.each([
    ["Can you write a polite reply to Jane Cooper (jane.cooper@northwind.test)?", ["Jane Cooper"]],
    ["Ask Jane Cooper about the invoice", ["Jane Cooper"]],
    ["Dear Sarah, thanks for waiting", ["Sarah"]],
    ["Hi Omar, quick question", ["Omar"]],
    ["Mr. Smith called twice", ["Smith"]],
    ["Please book Dr Xander Holt for Monday", ["Xander Holt"]],
    ["The customer Xander Holt wants a refund", ["Xander Holt"]],
    ["my name is Omar Haddad and I need help", ["Omar Haddad"]],
    ["Meeting with Mohammed bin Salman Al Saud", ["Mohammed bin Salman Al Saud"]],
    ["Puan Siti Aminah binti Abdullah will visit", ["Siti Aminah binti Abdullah"]],
    ["Forward this to Ronald McDonald", ["Ronald McDonald"]],
    ["Call Mr O'Neil today", ["O'Neil"]],
    ["Regards,\nJane", ["Jane"]],
    // A known first name right after a verb about contacting someone (found in testing: the model misses short fragments).
    ["ask Priya about it", ["Priya"]],
    ["please email Omar today", ["Omar"]],
  ])("%s", (text, expected) => {
    expect(names(text)).toEqual(expected);
  });

  it("finds Arabic names after a title, and known Arabic first names", () => {
    expect(names("السيد أحمد علي يطلب استرداد المبلغ")).toEqual(["أحمد علي"]);
    expect(names("مرحبا، اسمي سارة")).toEqual(["سارة"]);
    expect(names("اتصل محمد أمس")).toEqual(["محمد"]);
  });

  it("finds every value in a name column of a CSV", () => {
    const csv = "id,Customer name,email\n1,Jane Cooper,jane@x.test\n2,\"Haddad, Omar\",omar@x.test\n3,Siti Aminah,siti@x.test\n";
    expect(names(csv)).toEqual(["Jane Cooper", "Haddad, Omar", "Siti Aminah"]);
  });
});

describe("things that are not names", () => {
  it.each([
    "Will this work on Monday?",
    "Write to Microsoft Support about Visual Studio",
    "The Quick Brown Fox Jumps",
    "Dear Team, please review the draft",
    "Hi all, the build is green",
    "Send it to the London Office",
    "Omar said it's fine", // a first name alone, with no context, is below the threshold; the model decides
    "Call Austin office tomorrow",
    "Name, please reply\nJohn said hi",
    "const userName = getName(); // Returns The Name",
    "Hope you are well. Grace period ends in May.",
  ])("%s", (text) => {
    expect(names(text)).toEqual([]);
  });
});

describe("names with the rest of the engine", () => {
  it("are replaced by placeholders and kept consistent", () => {
    const text = "Reply to Jane Cooper, then cc Jane Cooper's manager Mr Holt.";
    const r = redact(text, scan(text), new PlaceholderVault());
    expect(r.text).toBe("Reply to [NAME_1], then cc [NAME_1]'s manager Mr [NAME_2].");
  });

  it("hide a whole email rather than the name inside it", () => {
    expect(scan("Write to Jane.Cooper@acme.test").map((f) => f.detector)).toEqual(["email"]);
  });

  it("merge with names from the model, without duplicates", () => {
    const text = "Ask Omar about Jane Cooper";
    const model = [
      { detector: "person_name" as const, start: 4, end: 8, value: "Omar", confidence: 0.9, label: "NAME", detail: "Person's name (on device model)" },
      { detector: "person_name" as const, start: 15, end: 26, value: "Jane Cooper", confidence: 0.92, label: "NAME", detail: "Person's name (on device model)" },
    ];
    const ev = evaluate(text, defaultPolicy(), { modelFindings: model });
    expect(ev.findings.map((f) => f.value)).toEqual(["Omar", "Jane Cooper"]);
    expect(ev.counts).toEqual({ person_name: 2 });
  });

  it("can be switched off by policy", () => {
    const policy = defaultPolicy();
    policy.actions.person_name = "off";
    expect(evaluate("Reply to Jane Cooper", policy).decision).toBe("allow");
  });
});
