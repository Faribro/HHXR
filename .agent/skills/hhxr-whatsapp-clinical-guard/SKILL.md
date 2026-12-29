---
name: hhxr-whatsapp-clinical-guard
description: Enforces Meta Cloud API v27.0 security, RBAC isolation, clinical TB/HIV privacy, interactive payload limits, and two-step Google Sheets write safety for SAMADHAAN HHXR. Use whenever creating, editing, or auditing files under lib/whatsapp/**, app/api/whatsapp/**, tests/whatsapp*.test.ts, or WhatsApp-related middleware/Sheets integrations.
---

# SAMADHAAN HHXR — WhatsApp Clinical & Security Guardrails

Apply every rule below strictly when building or modifying any WhatsApp webhook, router, onboarding flow, tool registry, reminder job, or Google Sheets write-back path in `HHXR`.

## 1. Zero Secret & Zero PII Exposure
- **Forbidden file reads/prints:** Never open, `view_file`, `cat`, `echo`, or log `.env*`, `$env:USERPROFILE\Downloads\*.txt`, `FACEBOOK-2FA-RecoveryCodes*`, Meta tokens, `META_APP_SECRET`, or `META_WEBHOOK_VERIFY_TOKEN`.
- **Phone & clinical privacy:** Never store or log raw `wa_id` phone numbers, message text, OTP codes, inmate full names, or HIV/TB statuses. Key all bindings, rate limits, and audit entries by `waIdHash = HMAC-SHA256(normalizedWaId, AUTH_OTP_PEPPER)`.
- **Bulk lists & digests:** Return only coded Patient/Serial IDs, Facility/Jail names, counts, and overdue days. Never combine inmate names with HIV/TB diagnoses in WhatsApp lists or reminder emails.

## 2. Meta Cloud API v27.0 Webhook & HTTP Security
- **Graph API version:** Default to `v27.0` (`process.env.META_GRAPH_API_VERSION || "v27.0"`), defensively `.trim()` all env secrets.
- **Raw body HMAC verification:** Read `const rawBody = await req.text()` BEFORE parsing JSON. Verify `X-Hub-Signature-256` (`sha256=<hex>`) using `crypto.timingSafeEqual`. Reject missing, malformed, or mismatched signatures with `403`.
- **`GET` challenge verification:** Validate `hub.mode === "subscribe"` and timing-safe equality against `META_WEBHOOK_VERIFY_TOKEN`.
- **Mandatory response headers:** Emit `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff` on every `/api/whatsapp/**` response (`200`, `400`, `401`, `403`, `500`).
- **Timeouts & idempotency:** Wrap outbound Graph API calls in `AbortSignal.timeout(4000)` (prevents Cloud Run CPU throttling mid-flight while beating Meta's 5s timeout). Deduplicate inbound `messageId`s to prevent duplicate replies on Meta retries. Keep the Phase 0 `"ping"` beam reply working unchanged.
- **Middleware:** Allow only `/api/whatsapp/webhook` (HMAC/verify-token guarded) and `/api/whatsapp/reminders/digest` (timing-safe Bearer `WHATSAPP_REMINDER_CRON_SECRET` guarded) past NextAuth cookie checks. Never loosen any `/api/vision/**` or `/api/v1/**` matcher.

## 3. Role-Based Access Control (Enforced in Code, Never Prompting)
- **Identity source of truth:** Bind `waIdHash` via 6-digit Email OTP sent through existing `APPS_SCRIPT_OTP_ENDPOINTS_JSON`, verified against existing HHXR ACLs. Refresh ACLs every 15 minutes; immediately set `active: false` if removed from ACL.
- **`PM` role:** Strictly **read-only** across all 8 states (`GA, GJ, JK, MP, MH, MN, MZ, UK`) using canonical `lib/metrics/cascadeMetrics.ts` and Vision baseline helpers. Never expose or permit write tools for `PM`, even on spoofed button IDs.
- **`SPM` & `M&E` roles:** Hard-locked server-side to `user.states`. Reject any cross-state read, lookup, or write with `403` before touching Sheets data. Require `user.canWriteSheets === true` for any mutation.
- **Task-oriented scope:** Keep replies strictly limited to SAMADHAAN HHXR clinical/program operations (compliant with Meta's business messaging rules); deflect off-topic queries back to the HHXR menu.

## 4. Two-Step Sheet Write-Back Safety
- **Global safety switch:** Gate all real spreadsheet writes behind `WHATSAPP_WRITE_MODE === "live"` (default `"dry-run"`). In `"dry-run"` mode, execute full RBAC, validation, row lookup, row hashing, and audit logging with `dryRun: true` and `0` Sheets mutations.
- **Writable column allowlist:** Permit updates ONLY to approved follow-up/clinical status columns on the state's authorized Sheet A. Never allow modifying registration IDs, demographics, or formula columns.
- **Mandatory human confirmation:** Never write on a single message. Stage to `wa_pending_writes` (`5`-min lazy expiry), send a `Before -> After` interactive card (`Confirm & Save` / `Cancel`), and commit ONLY when the SAME `waIdHash` clicks confirm.
- **Optimistic concurrency & injection defense:** Compute `expectedRowHash` (SHA-256 of watched cells) at staging and re-verify before writing; abort cleanly if modified on the web portal. Neutralize spreadsheet formula injection by stripping leading `=`, `+`, `-`, `@` on free-text fields (`remarks`). Invalidate the state's cache in `sheetsEngine.ts` after a live write.

## 5. Meta Interactive Payload Caps & Free-Tier Rules
- **Zero paid templates:** Never call paid business-initiated WhatsApp template APIs. Send proactive overdue digests via existing free Apps Script email with `https://wa.me/918851478161?text=pending`.
- **Enforce hard payload clamps in `lib/whatsapp/client.ts`:**
  - Reply Buttons: `1..3` buttons, `title <= 20` chars, `id <= 256` chars, `body <= 1024` chars.
  - List Messages: `<= 10` total rows, row `title <= 24` chars, `description <= 72` chars, menu button `<= 20` chars.
- **Combine responses:** Prefer one structured reply over multiple fragmented messages to conserve the 1,000 free monthly service replies.

## 6. Verification Checklist (Required Before Completion)
Preserve `UI_HITS: 0`, `/login`, `TopHeader.tsx`, `/dashboard/map`, `/viewer/**`, `/api/vision/**`, `Files_transmitter/`, and `cs-p3-production/`. Run all 5 gates back-to-back before finishing:
1. `UI_HITS: 0`
2. `npm run type-check`
3. `npm test` (must include RBAC isolation, HMAC rejection, concurrency mismatch, formula injection, and dry-run vs live tests)
4. `npm run lint -- --quiet`
5. `npm run build`
