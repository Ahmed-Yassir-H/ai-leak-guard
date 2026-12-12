import { describe, expect, it } from "vitest";
import { defaultPolicy, evaluate } from "../src";
import { detectAddresses } from "../src/detectors/addresses";

/** Addresses the rules report at or above the default threshold. */
const found = (text: string) => detectAddresses(text).filter((f) => f.confidence >= 0.5).map((f) => f.value);

describe("street addresses", () => {
  it.each([
    ["Please send the package to 221B Baker Street, London NW1 6XE.", "221B Baker Street, London NW1 6XE"],
    ["She lives at 1600 Pennsylvania Avenue NW, Washington, DC 20500.", "1600 Pennsylvania Avenue NW, Washington, DC 20500"],
    ["Customer address: No. 12, Jalan Bukit Bintang, 55100 Kuala Lumpur.", "No. 12, Jalan Bukit Bintang, 55100 Kuala Lumpur"],
    ["Deliver to 45 Lorong Hang Jebat, Melaka 75200 by Friday.", "45 Lorong Hang Jebat, Melaka 75200"],
    ["Office is at Jalan Ampang, 50450 Kuala Lumpur.", "Jalan Ampang, 50450 Kuala Lumpur"],
    ["No. 8, Jalan SS 2/24, Petaling Jaya", "No. 8, Jalan SS 2/24, Petaling Jaya"],
    ["Ship it to 742 Evergreen Terrace, Springfield. Thanks", "742 Evergreen Terrace, Springfield"],
    ["address: 14 Rue de Rivoli, Paris", "14 Rue de Rivoli, Paris"],
    ["15 rue de la Paix, 75002 Paris", "15 rue de la Paix, 75002 Paris"],
    ["Wohnt in Hauptstraße 5, 10115 Berlin", "Hauptstraße 5, 10115 Berlin"],
    ["Send to PO Box 1234, Dubai", "PO Box 1234, Dubai"],
    ["Unit 3, 25 King St\nSydney NSW 2000", "Unit 3, 25 King St\nSydney NSW 2000"],
    ["Ship to 9 Willow Way, Leeds LS1 4AP", "9 Willow Way, Leeds LS1 4AP"],
    ["العنوان: شارع الملك فهد 1234، الرياض 12345", "شارع الملك فهد 1234، الرياض 12345"],
    ["Bill to: Mr Omar Haddad\nNo. 12, Jalan Bukit Bintang, 55100 Kuala Lumpur\nPaid with card", "No. 12, Jalan Bukit Bintang, 55100 Kuala Lumpur"],
    ["Ship to 9 Willow Way, Leeds\nThanks a lot", "9 Willow Way, Leeds"],
  ])("finds %j", (text, address) => {
    expect(found(text)).toEqual([address]);
  });

  it.each([
    "We are opening a new office in London next month.",
    "I read 3 chapters on Main Street history.",
    "Meet me on Baker Street at 5.",
    "The meeting is at 10:30 Main Hall Road?",
    "Version 1.2 St Andrews release notes",
    "We have 3 Dr appointments",
    "Our team of 12 People Way more than expected",
    "There are 3 Better Way options",
    "شارع الملك فهد مزدحم اليوم",
    "const street = row[3]; // Street name column",
  ])("ignores %j", (text) => {
    expect(found(text)).toEqual([]);
  });

  it("is replaced by one placeholder in the engine", () => {
    const text = "Customer Jane Cooper lives at 221B Baker Street, London NW1 6XE.";
    const ev = evaluate(text, defaultPolicy());
    expect(ev.findings.map((f) => [f.label, f.value])).toEqual([
      ["NAME", "Jane Cooper"],
      ["ADDRESS", "221B Baker Street, London NW1 6XE"],
    ]);
    expect(ev.decision).toBe("redact");
  });

  it("can be switched off by policy", () => {
    const policy = defaultPolicy();
    policy.actions.street_address = "off";
    const ev = evaluate("Ship to 9 Willow Way, Leeds LS1 4AP", policy);
    expect(ev.decision).toBe("allow");
  });
});
