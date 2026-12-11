import { describe, expect, it } from "vitest";
import { scan } from "../src";
import { UPPER_DIGITS, fake, join } from "./helpers";

const found = (text: string, min = 0.5) => scan(text, { minConfidence: min });
const ids = (text: string, min = 0.5) => found(text, min).map((f) => f.detector);

describe("API keys", () => {
  const cases: Array<[string, string]> = [
    ["AWS access key", join("AKIA", fake(16, 3, UPPER_DIGITS))],
    ["GitHub token", join("gh", "p_", fake(36, 4))],
    ["Stripe live key", ["sk", "live", fake(24, 5)].join("_")],
    ["OpenAI API key", ["sk", "proj", fake(48, 6)].join("-")],
    ["Anthropic API key", ["sk", "ant", "api03", fake(90, 7)].join("-")],
    ["Google API key", join("AI", "za", fake(35, 8))],
    ["Slack token", join("xo", "xb-", "1234567890-", fake(24, 9))],
    ["Groq API key", join("gs", "k_", fake(52, 10))],
  ];
  for (const [detail, key] of cases) {
    it(`finds a ${detail}`, () => {
      const [f] = found(`config:\n  key: ${key}\n`);
      expect(f?.detector).toBe("api_key");
      expect(f?.detail).toBe(detail);
      expect(f?.value).toBe(key);
    });
  }

  it("ignores AWS documentation example keys", () => {
    expect(ids(join("aws_access_key_id = AKIA", "IOSFODNN7", "EXAMPLE"))).toEqual([]);
  });

  it("finds an AWS secret key next to its name", () => {
    const secret = fake(40, 11, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/+");
    const [f] = found(`aws_secret_access_key = ${secret}`);
    expect(f?.detail).toBe("AWS secret key");
    expect(f?.value).toBe(secret);
  });

  it("prefers the specific key type over the generic secret assignment", () => {
    const key = ["sk", "proj", fake(48, 12)].join("-");
    const fs = found(`OPENAI_API_KEY=${key}`);
    expect(fs).toHaveLength(1);
    expect(fs[0]?.detector).toBe("api_key");
  });
});

describe("private keys and tokens", () => {
  it("finds a PEM private key block, start to end", () => {
    const block = join("-----BEGIN ", "RSA PRIVATE KEY-----\n", fake(64, 13), "\n", fake(64, 14), "\n-----END ", "RSA PRIVATE KEY-----");
    const [f] = found(`here is my key\n${block}\nthanks`);
    expect(f?.detector).toBe("private_key");
    expect(f?.value).toBe(block);
  });

  it("finds a JWT", () => {
    const jwt = join("eyJ", fake(30, 15), ".eyJ", fake(60, 16), ".", fake(43, 17));
    expect(ids(`Authorization: Bearer ${jwt}`)).toEqual(["jwt"]);
  });
});

describe("connection strings", () => {
  it("finds a database URL with a real password", () => {
    const url = join("postgres", "://app_user:", fake(18, 18), "@db.internal:5432/prod");
    const [f] = found(`DATABASE_URL=${url}`);
    expect(f?.detector).toBe("connection_string");
    expect(f?.value).toBe(url);
  });

  it("ignores documentation style placeholders", () => {
    expect(ids(join("postgres://user:", "password@localhost:5432/mydb"))).toEqual([]);
    expect(ids("mongodb://admin:<password>@cluster0.example.net/test")).toEqual([]);
  });
});

describe("passwords and secrets in assignments", () => {
  it.each([
    ["DB_PASSWORD=Sup3rS3cret!", "Sup3rS3cret!"],
    ['{"password": "hunter2!"}', "hunter2!"],
    ["password: Winter2024", "Winter2024"],
    ["my password is Summer2024!", "Summer2024!"],
    ["كلمة المرور هي Qwerty@123", "Qwerty@123"],
    // Formatting around a password in prose is not part of it (found in live testing on ChatGPT).
    ["type `my password is Winter2024!` and press Enter", "Winter2024!"],
    ["(my password is Hunter2024).", "Hunter2024"],
    ["my password is **Summer2024!**", "Summer2024!"],
    ['my password is "Autumn2024!"', "Autumn2024!"],
    ["my password is pa(ss)word99", "pa(ss)word99"],
    [`SECRET_KEY = "${fake(40, 19)}"`, fake(40, 19)],
  ])("finds the value in %s", (text, value) => {
    const fs = found(text);
    expect(fs.map((f) => f.value)).toEqual([value]);
    expect(fs[0]?.detector).toBe("password");
  });

  it.each([
    "password: string",
    "const password = req.body.password;",
    "password = getPassword()",
    "password: ${DB_PASS}",
    "PASSWORD=process.env.DB_PASSWORD",
    "token = nextToken()",
    'api_key = "abc"',
    "<input type=\"password\" name=\"password\">",
    "Your password is incorrect.",
    "password: ********",
    "password: <your password here>",
    "if (password === confirmPassword) {",
    'throw new Error("Password must be at least 8 characters")',
  ])("does not flag %s", (text) => {
    expect(ids(text)).toEqual([]);
  });
});
