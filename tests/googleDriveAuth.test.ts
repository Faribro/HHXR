import test from "node:test";
import assert from "node:assert/strict";
import { resolveGoogleCredentialDescriptor } from "../lib/googleDriveAuth.ts";

test("split service account env vars unescape \\n private_key cleanly", () => {
  const desc = resolveGoogleCredentialDescriptor(
    {
      GOOGLE_SERVICE_ACCOUNT_EMAIL: '"svc@test.iam.gserviceaccount.com"',
      GOOGLE_PRIVATE_KEY: '"-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----\\n"',
    },
    () => false
  );
  assert.equal(desc.kind, "service_account");
  if (desc.kind === "service_account") {
    assert.equal(desc.clientEmail, "svc@test.iam.gserviceaccount.com");
    assert.ok(desc.privateKey.includes("\nABC\n"));
    assert.ok(!desc.privateKey.includes("\\n"));
  }
});

test("raw JSON and base64-encoded service account JSON resolve cleanly", () => {
  const saJson = JSON.stringify({
    type: "service_account",
    client_email: "sa@test.iam.gserviceaccount.com",
    private_key: "-----BEGIN PRIVATE KEY-----\\nXYZ\\n-----END PRIVATE KEY-----\\n",
  });

  const rawDesc = resolveGoogleCredentialDescriptor(
    { GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON: saJson },
    () => false
  );
  assert.equal(rawDesc.kind, "service_account");

  const b64 = Buffer.from(saJson, "utf8").toString("base64");
  const b64Desc = resolveGoogleCredentialDescriptor(
    { GOOGLE_SERVICE_ACCOUNT_JSON: b64 },
    () => false
  );
  assert.equal(b64Desc.kind, "service_account");
  if (b64Desc.kind === "service_account") {
    assert.equal(b64Desc.clientEmail, "sa@test.iam.gserviceaccount.com");
    assert.ok(b64Desc.privateKey.includes("\nXYZ\n"));
  }
});

test("authorized_user OAuth JSON does not require client_email", () => {
  const oauthJson = JSON.stringify({
    type: "authorized_user",
    client_id: "fake-client-id.apps.googleusercontent.com",
    client_secret: "fake-secret",
    refresh_token: "fake-refresh",
  });

  const desc = resolveGoogleCredentialDescriptor(
    { GOOGLE_APPLICATION_CREDENTIALS: "C:\\fake\\adc.json" },
    (p) => p.includes("adc.json"),
    () => oauthJson
  );
  assert.equal(desc.kind, "authorized_user");
  if (desc.kind === "authorized_user") {
    assert.equal(desc.source, "GOOGLE_APPLICATION_CREDENTIALS");
  }
});

test("empty env falls back cleanly to ADC", () => {
  const desc = resolveGoogleCredentialDescriptor({}, () => false);
  assert.deepEqual(desc, { kind: "adc", source: "ADC" });
});

test("malformed JSON throws clear non-secret diagnostic naming the env var", () => {
  assert.throws(
    () =>
      resolveGoogleCredentialDescriptor(
        { GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON: "{bad-json-secret-value" },
        () => false
      ),
    (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      return (
        msg.includes("GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON") &&
        !msg.includes("secret-value")
      );
    }
  );
});
