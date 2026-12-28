import fs from "fs";
import { GoogleAuth, UserRefreshClient } from "google-auth-library";

const SCOPES = [
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/devstorage.read_write",
];

let cachedAuth: GoogleAuth | null = null;
let cachedOAuthClient: UserRefreshClient | null = null;

function getGoogleAuth(): GoogleAuth {
  if (!cachedAuth) {
    cachedAuth = new GoogleAuth({ scopes: SCOPES });
  }
  return cachedAuth;
}

export async function getAccessToken(): Promise<string> {
  // Support local authorized_user OAuth credential JSON (even when missing "type" field)
  const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (credPath && fs.existsSync(credPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(credPath, "utf8")) as Record<string, unknown>;
      if (
        !parsed.client_email &&
        typeof parsed.client_id === "string" &&
        typeof parsed.client_secret === "string" &&
        typeof parsed.refresh_token === "string"
      ) {
        if (!cachedOAuthClient) {
          cachedOAuthClient = new UserRefreshClient(
            parsed.client_id,
            parsed.client_secret,
            parsed.refresh_token
          );
        }
        const tokenResponse = await cachedOAuthClient.getAccessToken();
        const token = typeof tokenResponse === "string" ? tokenResponse : tokenResponse?.token;
        if (token) return token;
      }
    } catch {
      // Fall through to standard ADC
    }
  }

  const client = await getGoogleAuth().getClient();
  const tokenResponse = await client.getAccessToken();
  const token = typeof tokenResponse === "string" ? tokenResponse : tokenResponse?.token;
  if (!token) {
    throw new Error("Unable to acquire Google Cloud ADC access token.");
  }
  return token;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function googleApiFetch<T = unknown>(
  url: string,
  init: RequestInit = {},
  maxRetries = 4
): Promise<T> {
  const token = await getAccessToken();
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await fetch(url, {
      ...init,
      headers,
      cache: "no-store",
    });

    if (res.ok) {
      if (res.status === 204) {
        return undefined as T;
      }
      return (await res.json()) as T;
    }

    if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
      const backoffMs = Math.min(8000, 750 * Math.pow(2, attempt)) + Math.floor(Math.random() * 400);
      await sleep(backoffMs);
      continue;
    }

    const errText = await res.text().catch(() => "");
    throw new Error(`Google API error ${res.status} on ${url}: ${errText.slice(0, 300)}`);
  }

  throw new Error(`Google API retry budget exhausted on ${url}`);
}
