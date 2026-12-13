/** What a company wants done when a detector fires. */
export type Action = "off" | "warn" | "redact" | "block";

/** The overall result for one paste, upload or message. "allow" means nothing was found. */
export type Decision = "allow" | "redact" | "warn" | "block";

export type Category = "secret" | "personal" | "financial" | "code" | "custom";

export const DETECTOR_IDS = [
  "private_key",
  "api_key",
  "jwt",
  "password",
  "connection_string",
  "secret_file",
  "person_name",
  "street_address",
  "email",
  "phone",
  "national_id",
  "passport",
  "credit_card",
  "iban",
  "source_code",
  "custom_term",
] as const;

export type DetectorId = (typeof DETECTOR_IDS)[number];

/** One sensitive thing found in a piece of text. */
export interface Finding {
  detector: DetectorId;
  /** Start offset in the scanned text (UTF-16 code units, like String.slice). */
  start: number;
  /** End offset, exclusive. */
  end: number;
  /** The matched text. Stays on the device: never logged or sent anywhere. */
  value: string;
  /** 0 to 1. Findings under the policy's minConfidence are ignored. */
  confidence: number;
  /** Placeholder label, e.g. EMAIL gives [EMAIL_1]. Custom terms carry their own label (CUSTOMER). */
  label: string;
  /** Human readable kind shown to the employee, e.g. "AWS access key" or "Visa card". */
  detail: string;
}

export interface CustomTerm {
  /** The word or phrase to look for, e.g. a customer or project name. */
  term: string;
  /** Placeholder label, e.g. CUSTOMER gives [CUSTOMER_1]. */
  label: string;
}

/** Company policy. Set in the dashboard, enforced in every employee's browser. */
export interface Policy {
  version: number;
  /** Action per detector. Missing entries use the detector's default. */
  actions: Record<DetectorId, Action>;
  /** Findings below this confidence are ignored. Higher means fewer false alarms. */
  minConfidence: number;
  /** On "warn", may the employee choose to send the original anyway? */
  allowOverride: boolean;
  /** Put real values back into the AI's answer on the employee's own screen. */
  restorePlaceholders: boolean;
  /** Customer names, project code names and other company words to treat as sensitive. */
  customTerms: CustomTerm[];
  /**
   * The same kind of terms as salted hashes: what the dashboard sends to browsers, so the
   * readable list never reaches employees' laptops (see detectors/hashed-terms.ts).
   */
  customTermHashes?: HashedTerms;
  /** Email addresses at these domains are not flagged (e.g. example.com, or the company's public domain). */
  allowedEmailDomains: string[];
  /** Exact values never flagged (e.g. the public support phone number). Case is ignored. */
  allowlist: string[];
  /** If set, only code containing one of these markers counts (e.g. "@acme/", "com.acme."). */
  codeMarkers: string[];
  /** Also run the on device model that finds names the rules miss (bundled with the extension, nothing is downloaded). */
  nameModel: boolean;
  /** Pastes with fewer non-empty lines than this are never treated as source code. */
  minCodeLines: number;
  /** "scan" reads text files before upload; "block" stops every upload; "allow" skips checks. */
  fileUploads: "allow" | "scan" | "block";
  /** Hostnames where protection runs. A subdomain of a listed host is covered too. */
  sites: string[];
}

/** Company terms as HMAC-SHA256(salt, words) hashes, cut to 16 hex characters. */
export interface HashedTerms {
  salt: string;
  entries: Array<{ h: string; label: string; n: number }>;
}

export interface ScanOptions {
  customTerms?: CustomTerm[];
  hashedTerms?: HashedTerms;
  allowedEmailDomains?: string[];
  allowlist?: string[];
  codeMarkers?: string[];
  minCodeLines?: number;
}

export interface Evaluation {
  decision: Decision;
  /** Findings that count under the policy (confidence high enough, action not "off"). */
  findings: Finding[];
  /** How many findings per detector. This (never the values) is what telemetry sends. */
  counts: Partial<Record<DetectorId, number>>;
  /** True when every finding behind the decision can be swapped for a placeholder. */
  canRedact: boolean;
}
