// Database schema, applied in order and recorded in schema_migrations.
// Applied migrations are history: never edit one, add a new one.
//
// Rules live in the database too (CHECK constraints), so a bug in the app
// can't store impossible data. In particular, the events table has no column
// that could hold what an employee typed: only site, kind of data, counts and
// outcome.
export const MIGRATIONS: Array<{ version: number; sql: string }> = [
  {
    version: 1,
    sql: `
CREATE TABLE organization (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  enrollment_key text NOT NULL CHECK (enrollment_key ~ '^[A-Za-z0-9_-]{20,200}$'),
  key_rotated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email) AND char_length(email) <= 254),
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  admin_id uuid NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE policies (
  version integer PRIMARY KEY CHECK (version > 0),
  policy jsonb NOT NULL,
  created_by uuid REFERENCES admins(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE installs (
  install_id uuid PRIMARY KEY,
  team text CHECK (char_length(team) <= 60),
  extension_version text CHECK (char_length(extension_version) <= 40),
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE events (
  id uuid PRIMARY KEY,
  install_id uuid NOT NULL REFERENCES installs(install_id) ON DELETE CASCADE,
  team text CHECK (char_length(team) <= 60),
  kind text NOT NULL CHECK (kind IN ('detection', 'false_alarm', 'visit')),
  site text NOT NULL CHECK (site ~ '^[a-z0-9.-]{1,253}$'),
  channel text CHECK (channel IN ('paste', 'drop', 'upload', 'submit')),
  decision text CHECK (decision IN ('allow', 'redact', 'warn', 'block')),
  outcome text CHECK (outcome IN ('auto_redacted', 'redacted', 'sent_anyway', 'cancelled', 'blocked')),
  counts jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(counts) = 'object'),
  policy_version integer,
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_occurred_idx ON events (occurred_at DESC);
CREATE INDEX events_kind_occurred_idx ON events (kind, occurred_at DESC);
`,
  },
  {
    // Rate limits shared by every server instance (sign in, first admin setup).
    // Keys are HMAC hashes: no raw IP address or email is stored.
    version: 2,
    sql: `
CREATE TABLE rate_limits (
  key text PRIMARY KEY CHECK (char_length(key) <= 80),
  hits integer NOT NULL CHECK (hits >= 0),
  reset_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rate_limits_reset_idx ON rate_limits (reset_at);
`,
  },
  {
    // Two step sign in (authenticator app codes) and several admins per company.
    // The authenticator secret is stored encrypted (AES-256-GCM, MFA_ENCRYPTION_KEY),
    // recovery codes only as hashes, and invite links only as hashes of their token.
    version: 3,
    sql: `
ALTER TABLE admins
  ADD COLUMN mfa_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN mfa_secret_enc text,
  ADD COLUMN mfa_last_step integer,
  ADD COLUMN mfa_recovery_hashes text[] NOT NULL DEFAULT '{}',
  ADD COLUMN mfa_enabled_at timestamptz,
  ADD COLUMN invited_by uuid REFERENCES admins(id) ON DELETE SET NULL,
  ADD CONSTRAINT admins_mfa_secret_when_enabled CHECK (NOT mfa_enabled OR (mfa_secret_enc IS NOT NULL AND mfa_enabled_at IS NOT NULL));

-- Between a correct password and a correct code, a session proves the password only and opens nothing.
ALTER TABLE sessions ADD COLUMN awaiting_mfa boolean NOT NULL DEFAULT false;

CREATE TABLE invites (
  token_hash text PRIMARY KEY,
  email text NOT NULL UNIQUE CHECK (email = lower(email) AND char_length(email) <= 254),
  invited_by uuid NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
`,
  },
  {
    // A company setting to require two step sign in, a random salt for sending company
    // terms to browsers as hashes, and a log of what admins did. The log keeps the
    // admin's email as it was (admins can be removed) and a short detail, never a secret.
    version: 4,
    sql: `
ALTER TABLE organization
  ADD COLUMN require_mfa boolean NOT NULL DEFAULT false,
  ADD COLUMN term_salt text NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', '') CHECK (term_salt ~ '^[0-9a-f]{32}$');

CREATE TABLE admin_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  at timestamptz NOT NULL DEFAULT now(),
  admin_email text CHECK (char_length(admin_email) <= 254),
  action text NOT NULL CHECK (action IN (
    'org_created', 'signed_in', 'policy_saved', 'key_replaced',
    'admin_invited', 'invite_cancelled', 'invite_accepted', 'admin_removed',
    'mfa_enabled', 'mfa_disabled', 'password_changed', 'require_mfa_on', 'require_mfa_off'
  )),
  detail text CHECK (char_length(detail) <= 300)
);
CREATE INDEX admin_activity_at_idx ON admin_activity (at DESC);
`,
  },
];
