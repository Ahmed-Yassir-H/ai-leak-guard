import type { Action, Category, DetectorId } from "./types";

export interface DetectorInfo {
  id: DetectorId;
  name: string;
  category: Category;
  description: string;
  /** Placeholder label used when redacting. */
  label: string;
  /** Can a finding be replaced by a placeholder? Source code can't: the code is the point. */
  redactable: boolean;
  defaultAction: Action;
}

/**
 * Every detector, with sensible defaults. Defaults lean on redacting (the AI
 * still gets a useful prompt, the employee is barely slowed down) and save
 * blocking for things that are never needed in a prompt.
 */
export const DETECTORS: Record<DetectorId, DetectorInfo> = {
  private_key: {
    id: "private_key",
    name: "Private keys",
    category: "secret",
    description: "SSH, TLS and PGP private key blocks.",
    label: "PRIVATE_KEY",
    redactable: true,
    defaultAction: "block",
  },
  api_key: {
    id: "api_key",
    name: "API keys and tokens",
    category: "secret",
    description: "Keys for AWS, Google, GitHub, Stripe, Slack, OpenAI, Anthropic and 15 more services.",
    label: "API_KEY",
    redactable: true,
    defaultAction: "redact",
  },
  jwt: {
    id: "jwt",
    name: "Login tokens (JWT)",
    category: "secret",
    description: "Signed session and access tokens that let someone act as a user.",
    label: "TOKEN",
    redactable: true,
    defaultAction: "redact",
  },
  password: {
    id: "password",
    name: "Passwords and secrets",
    category: "secret",
    description: 'Values written next to words like password, secret or token ("DB_PASSWORD=...").',
    label: "PASSWORD",
    redactable: true,
    defaultAction: "redact",
  },
  connection_string: {
    id: "connection_string",
    name: "Database connection strings",
    category: "secret",
    description: "Database and service addresses with a username and password inside.",
    label: "CONNECTION_STRING",
    redactable: true,
    defaultAction: "redact",
  },
  secret_file: {
    id: "secret_file",
    name: "Secret files",
    category: "secret",
    description: "Uploads named like .env, id_rsa, *.pem or *.pfx.",
    label: "SECRET_FILE",
    redactable: false,
    defaultAction: "block",
  },
  person_name: {
    id: "person_name",
    name: "People's names",
    category: "personal",
    description: "Names after titles, greetings and words like customer or patient, first and last name pairs, name columns in files, and anything the on device model finds.",
    label: "NAME",
    redactable: true,
    defaultAction: "redact",
  },
  street_address: {
    id: "street_address",
    name: "Street addresses",
    category: "personal",
    description: "A house number with a street (Baker Street, Jalan Bukit Bintang, rue de Rivoli, Arabic street names), PO boxes, and the city and postcode after them. A street name on its own isn't flagged.",
    label: "ADDRESS",
    redactable: true,
    defaultAction: "redact",
  },
  email: {
    id: "email",
    name: "Email addresses",
    category: "personal",
    description: "Customer and staff email addresses.",
    label: "EMAIL",
    redactable: true,
    defaultAction: "redact",
  },
  phone: {
    id: "phone",
    name: "Phone numbers",
    category: "personal",
    description: "International numbers, and local numbers written next to words like phone or mobile.",
    label: "PHONE",
    redactable: true,
    defaultAction: "redact",
  },
  national_id: {
    id: "national_id",
    name: "National ID numbers",
    category: "personal",
    description: "US SSN, UK National Insurance, UAE Emirates ID, Saudi ID and Iqama, Malaysian MyKad.",
    label: "ID_NUMBER",
    redactable: true,
    defaultAction: "redact",
  },
  passport: {
    id: "passport",
    name: "Passport numbers",
    category: "personal",
    description: "Passport numbers written next to the word passport.",
    label: "PASSPORT",
    redactable: true,
    defaultAction: "redact",
  },
  credit_card: {
    id: "credit_card",
    name: "Payment card numbers",
    category: "financial",
    description: "Card numbers that pass the Luhn checksum and match a real card network.",
    label: "CARD",
    redactable: true,
    defaultAction: "block",
  },
  iban: {
    id: "iban",
    name: "Bank account numbers (IBAN)",
    category: "financial",
    description: "IBANs with a valid country length and check digits.",
    label: "IBAN",
    redactable: true,
    defaultAction: "redact",
  },
  source_code: {
    id: "source_code",
    name: "Source code",
    category: "code",
    description: "Pastes that look like program code. Add code markers to only flag your company's code.",
    label: "SOURCE_CODE",
    redactable: false,
    defaultAction: "warn",
  },
  custom_term: {
    id: "custom_term",
    name: "Company terms",
    category: "custom",
    description: "Customer names, project code names and other words from your own list.",
    label: "CUSTOMER",
    redactable: true,
    defaultAction: "redact",
  },
};

export const CATEGORY_NAMES: Record<Category, string> = {
  secret: "Passwords, keys and secrets",
  personal: "Personal data",
  financial: "Financial data",
  code: "Company code",
  custom: "Your company's terms",
};
