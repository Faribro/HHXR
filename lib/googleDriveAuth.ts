import fs from "node:fs";
import { GoogleAuth, JWT, UserRefreshClient } from "google-auth-library";

export const DEFAULT_GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/devstorage.read_write",
] as const;

export type ResolvedCredentialDescriptor =
  | {
      kind: "service_account";
      source: string;
      clientEmail: string;
      privateKey: string;
    }
  | {
      kind: "authorized_user";
      source: string;
      clientId: string;
      clientSecret: string;
      refreshToken: string;
    }
  | {
      kind: "keyfile";
      source: "GOOGLE_APPLICATION_CREDENTIALS";
      keyFilename: string;
    }
  | {
      kind: "adc";
      source: "ADC";
    };

function stripSurroundingQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function unescapePrivateKey(key: string): string {
  return stripSurroundingQuotes(key).replace(/\\n/g, "\n").trim();
}

function parseJsonOrBase64(raw: string, varName: string): Record<string, unknown> {
  const unwrapped = stripSurroundingQuotes(raw);
  let text = unwrapped;
  if (!text.startsWith("{")) {
    try {
      const decoded = Buffer.from(text, "base64").toString("utf8").trim();
      if (decoded.startsWith("{")) {
        text = decoded;
      }
    } catch {
      // fall through to JSON.parse error below
    }
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("not an object");
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new Error(`${varName} is malformed JSON (expected service account or authorized_user JSON).`);
  }
}

function descriptorFromParsedObject(
  parsed: Record<string, unknown>,
  source: string
): ResolvedCredentialDescriptor {
  const clientEmail =
    typeof parsed.client_email === "string" ? parsed.client_email.trim() : "";
  const privateKey =
    typeof parsed.private_key === "string" ? unescapePrivateKey(parsed.private_key) : "";

  if (clientEmail && privateKey) {
    return {
      kind: "service_account",
      source,
      clientEmail,
      privateKey,
    };
  }

  const clientId = typeof parsed.client_id === "string" ? parsed.client_id.trim() : "";
  const clientSecret =
    typeof parsed.client_secret === "string" ? parsed.client_secret.trim() : "";
  const refreshToken =
    typeof parsed.refresh_token === "string" ? parsed.refresh_token.trim() : "";

  if (
    (parsed.type === "authorized_user" || (!clientEmail && clientId && refreshToken)) &&
    clientId &&
    clientSecret &&
    refreshToken
  ) {
    return {
      kind: "authorized_user",
      source,
      clientId,
      clientSecret,
      refreshToken,
    };
  }

  throw new Error(
    `${source} is missing client_email/private_key or authorized_user client_id/client_secret/refresh_token.`
  );
}

/**
 * Pure, side-effect-safe credential resolver with strict priority order:
 * 1. Split service-account env vars (email + private key)
 * 2. Full JSON (or base64-encoded JSON) env var — supports both service_account and authorized_user
 * 3. Keyfile path (`GOOGLE_APPLICATION_CREDENTIALS`) when present on disk
 * 4. Cloud Run / local ADC fallback (no `credentials: {}` passed)
 */
export function resolveGoogleCredentialDescriptor(
  env: Record<string, string | undefined> = process.env,
  fileExists: (p: string) => boolean = fs.existsSync,
  readFile: (p: string) => string = (p) => fs.readFileSync(p, "utf8")
): ResolvedCredentialDescriptor {
  // Priority 1: Split Service Account env vars
  const splitEmail = stripSurroundingQuotes(
    env.GOOGLE_SERVICE_ACCOUNT_EMAIL || env.GOOGLE_CLIENT_EMAIL || ""
  );
  const splitKeyRaw = env.GOOGLE_PRIVATE_KEY || "";
  if (splitEmail || splitKeyRaw) {
    const splitKey = unescapePrivateKey(splitKeyRaw);
    if (!splitEmail || !splitKey) {
      throw new Error(
        "Split service account env vars are incomplete (both email and GOOGLE_PRIVATE_KEY are required)."
      );
    }
    return {
      kind: "service_account",
      source: env.GOOGLE_SERVICE_ACCOUNT_EMAIL
        ? "GOOGLE_SERVICE_ACCOUNT_EMAIL"
        : "GOOGLE_CLIENT_EMAIL",
      clientEmail: splitEmail,
      privateKey: splitKey,
    };
  }

  // Priority 2: Full JSON (or base64 JSON) env vars
  const jsonVars = [
    "GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON",
    "GOOGLE_SERVICE_ACCOUNT_JSON",
    "GOOGLE_CREDENTIALS_JSON",
    "GOOGLE_CREDENTIALS",
  ] as const;

  for (const name of jsonVars) {
    const raw = env[name];
    if (raw && raw.trim()) {
      const parsed = parseJsonOrBase64(raw, name);
      return descriptorFromParsedObject(parsed, name);
    }
  }

  // Priority 3: Keyfile path (inspect JSON to support authorized_user cleanly)
  const credPath = stripSurroundingQuotes(env.GOOGLE_APPLICATION_CREDENTIALS || "");
  if (credPath && fileExists(credPath)) {
    const parsed = parseJsonOrBase64(readFile(credPath), "GOOGLE_APPLICATION_CREDENTIALS");
    return descriptorFromParsedObject(parsed, "GOOGLE_APPLICATION_CREDENTIALS");
  }

  // Priority 4: ADC fallback (never pass `credentials: {}`)
  return {
    kind: "adc",
    source: "ADC",
  };
}

let cachedClientKey = "";
let cachedTokenProvider: (() => Promise<string>) | null = null;

/**
 * Returns a fresh OAuth2 access token using the strict shared credential factory.
 * Supports split SA vars, raw/base64 SA JSON, OAuth `authorized_user` JSON, keyfiles, and Cloud Run ADC.
 */
export async function getSharedDriveAccessToken(
  scopes: readonly string[] = DEFAULT_GOOGLE_SCOPES
): Promise<string> {
  const scopeKey = scopes.join(",");
  if (cachedTokenProvider && cachedClientKey === scopeKey) {
    return cachedTokenProvider();
  }

  const desc = resolveGoogleCredentialDescriptor();
  let provider: () => Promise<string>;

  if (desc.kind === "service_account") {
    const jwt = new JWT({
      email: desc.clientEmail,
      key: desc.privateKey,
      scopes: [...scopes],
    });
    provider = async () => {
      const res = await jwt.getAccessToken();
      const token = typeof res === "string" ? res : res?.token;
      if (!token) throw new Error(`Unable to acquire access token via ${desc.source}.`);
      return token;
    };
  } else if (desc.kind === "authorized_user") {
    const oauth = new UserRefreshClient(
      desc.clientId,
      desc.clientSecret,
      desc.refreshToken
    );
    provider = async () => {
      const res = await oauth.getAccessToken();
      const token = typeof res === "string" ? res : res?.token;
      if (!token) throw new Error(`Unable to acquire access token via ${desc.source}.`);
      return token;
    };
  } else if (desc.kind === "keyfile") {
    const auth = new GoogleAuth({ keyFilename: desc.keyFilename, scopes: [...scopes] });
    provider = async () => {
      const client = await auth.getClient();
      const res = await client.getAccessToken();
      const token = typeof res === "string" ? res : res?.token;
      if (!token) throw new Error("Unable to acquire access token via GOOGLE_APPLICATION_CREDENTIALS.");
      return token;
    };
  } else {
    const auth = new GoogleAuth({ scopes: [...scopes] });
    provider = async () => {
      const client = await auth.getClient();
      const res = await client.getAccessToken();
      const token = typeof res === "string" ? res : res?.token;
      if (!token) throw new Error("Unable to acquire Google Cloud ADC access token.");
      return token;
    };
  }

  cachedClientKey = scopeKey;
  cachedTokenProvider = provider;
  return provider();
}
