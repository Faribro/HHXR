import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { emptyCascadeMetrics } from "../lib/metrics/cascadeMetrics.ts";
import { classifyTurnIntent } from "../lib/whatsapp/intentGateway.ts";
import {
  clearOkfCache,
  loadOkfDocuments,
  lookupProgramKnowledge,
  OKF_MAX_CHARS,
} from "../lib/whatsapp/okfKnowledge.ts";
import { handleInboundWhatsAppEvent } from "../lib/whatsapp/router.ts";
import { MemoryWhatsAppStore, type WaBindingRecord } from "../lib/whatsapp/store.ts";
import { getLlmToolsForUser, type WhatsAppDataProvider } from "../lib/whatsapp/tools/registry.ts";
import { VertexGeminiAgentAdapter } from "../lib/whatsapp/vertexGeminiAdapter.ts";
import { hashWaId } from "../lib/whatsapp/webhook.ts";

const PEPPER = "pass54_okf_test_pepper";
const NOW = Date.parse("2026-12-30T06:00:00.000Z");

test("Pass 54: All .okf/**/*.md load cleanly, have valid type frontmatter, zero secrets/PII, and valid index links", () => {
  clearOkfCache();
  const docs = loadOkfDocuments();
  assert.ok(docs.length >= 8, `Expected >= 8 OKF docs, got ${docs.length}`);

  const validTypes = new Set(["index", "reference", "schema", "metric-definition", "policy", "runbook"]);
  for (const doc of docs) {
    assert.ok(validTypes.has(doc.type), `Invalid type "${doc.type}" in ${doc.relPath}`);
    assert.ok(doc.body.length > 40, `Doc body too short in ${doc.relPath}`);
    assert.ok(
      !/BEGIN (RSA )?PRIVATE KEY|META_APP_SECRET|AUTH_OTP_PEPPER|@gmail\.com/i.test(doc.body),
      `Unexpected secret/personal email in ${doc.relPath}`
    );
  }

  // Every relative Markdown link in index.md resolves to an existing file
  const okfRoot = path.join(process.cwd(), ".okf");
  const indexRaw = fs.readFileSync(path.join(okfRoot, "index.md"), "utf8");
  const linkRe = /\[[^\]]+\]\(([^)]+\.md)\)/g;
  let match: RegExpExecArray | null;
  let linkCount = 0;
  while ((match = linkRe.exec(indexRaw)) !== null) {
    linkCount += 1;
    const target = path.resolve(okfRoot, match[1]!);
    assert.equal(fs.existsSync(target), true, `Broken index.md link: ${match[1]}`);
  }
  assert.ok(linkCount >= 7, `Expected >= 7 topic links in index.md, got ${linkCount}`);

  // Dockerfile copies .okf into production runner image & .dockerignore allows .okf/**/*.md
  const df = fs.readFileSync(path.join(process.cwd(), "Dockerfile"), "utf8");
  assert.match(df, /COPY --from=builder.*\/app\/\.okf \.\/\.okf/);
  const di = fs.readFileSync(path.join(process.cwd(), ".dockerignore"), "utf8");
  assert.match(di, /!\.okf\/\*\*\/\*\.md/);
});

test("Pass 54: lookupProgramKnowledge retrieves exact curated docs under <= 1800 chars", () => {
  const att = lookupProgramKnowledge("ATT overdue vs missing dates");
  assert.ok(att.matchedDocs.length >= 1 && att.matchedDocs.length <= 2);
  assert.equal(att.matchedDocs[0]?.relPath, "metrics/overdue-and-backlogs.md");
  assert.ok(att.content.length <= OKF_MAX_CHARS);
  assert.match(att.content, /3 days/);
  assert.match(att.content, /7 days/);

  const akross = lookupProgramKnowledge("difference between AKROSS and P&OCS_HHXR_P2");
  const akrossPaths = akross.matchedDocs.map((d) => d.relPath);
  assert.ok(akrossPaths.includes("sources/akross-davo-vision.md"));
  assert.ok(akross.content.length <= OKF_MAX_CHARS);

  const rbac = lookupProgramKnowledge("PM read-only RBAC permissions Confirm & Save");
  assert.equal(rbac.matchedDocs[0]?.relPath, "policies/rbac-and-write-safety.md");
  assert.ok(rbac.content.length <= OKF_MAX_CHARS);
});

test("Pass 54: POLICY_OR_SOP_QUERY forces lookup_program_knowledge, passes groundingGuard & emits zero asterisks", async () => {
  assert.equal(classifyTurnIntent("how is overdue calculated?").intent, "POLICY_OR_SOP_QUERY");
  assert.equal(classifyTurnIntent("which sheet updates when I save?").intent, "POLICY_OR_SOP_QUERY");
  assert.equal(
    classifyTurnIntent("difference between AKROSS and P&OCS_HHXR_P2?").intent,
    "POLICY_OR_SOP_QUERY"
  );
  assert.equal(
    classifyTurnIntent("why does ATT overdue differ from TB+ not on treatment?").intent,
    "POLICY_OR_SOP_QUERY"
  );

  const store = new MemoryWhatsAppStore();
  const phone = "919900000011";
  const pm: WaBindingRecord = {
    waIdHash: hashWaId(phone, PEPPER),
    email: "pm@allianceindia.org",
    displayName: "PM",
    role: "PM",
    states: ["*"],
    canWriteSheets: false,
    boundAt: NOW,
    lastAclVerifiedAt: NOW,
    active: true,
  };
  await store.saveBinding(pm);

  // Exposed for ALL authenticated roles (PM, SPM, ME)
  assert.ok(getLlmToolsForUser(pm).some((t) => t.name === "lookup_program_knowledge"));
  assert.ok(
    getLlmToolsForUser({ ...pm, role: "SPM", states: ["MH"], canWriteSheets: true }).some(
      (t) => t.name === "lookup_program_knowledge"
    )
  );
  assert.ok(
    getLlmToolsForUser({ ...pm, role: "ME", states: ["MH"], canWriteSheets: false }).some(
      (t) => t.name === "lookup_program_knowledge"
    )
  );

  let round = 0;
  let round1Mode = "";
  let declaredToolNames: string[] = [];

  const adapter = new VertexGeminiAgentAdapter({
    project: "medical-migration",
    location: "global",
    model: "gemini-3.1-flash-lite",
    timeoutMs: 5000,
    maxRounds: 3,
    temperature: 0.3,
    maxOutputTokens: 500,
    getAccessToken: async () => "mock-tok",
    fetchFn: async (_url, init) => {
      const body = JSON.parse(String(init?.body || "{}"));
      round += 1;
      if (round === 1) {
        round1Mode = body.toolConfig?.functionCallingConfig?.mode || "";
        declaredToolNames = (body.tools?.[0]?.functionDeclarations || []).map(
          (f: { name: string }) => f.name
        );
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [
                    {
                      functionCall: {
                        id: "okf_1",
                        name: "lookup_program_knowledge",
                        args: { query: "how is overdue calculated 3 days 7 days missing date" },
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                role: "model",
                parts: [
                  {
                    text: "Overdue uses 3 days for referral, 7 days for test results, and 3 days for ATT/ART initiation. Total Pending includes rows with blank or unparsed dates, which are counted separately from dated overdue cases.",
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    },
  });

  const data: WhatsAppDataProvider = {
    async getNationalCascade() {
      return emptyCascadeMetrics();
    },
    async getAllStatesSummary() {
      return [];
    },
    async getStateDetail() {
      return null;
    },
    async getPendingBacklog() {
      return { pendingReferralOverdue: 0, pendingResultOverdue: 0, pendingAttOverdue: 0, totalActionablePending: 0 };
    },
    async getMissingVisionFiles() {
      return { totalConducted: 0, totalReady: 0, totalMissingEncounters: 0, totalMissingDcm: 0, totalMissingPdf: 0, partners: [] };
    },
    async listDueCases() {
      return [];
    },
    async lookupCaseById() {
      return null;
    },
    async applySheetWrite() {},
  };

  const res = await handleInboundWhatsAppEvent(
    { kind: "text", messageId: "okf-turn-1", from: phone, text: "how is overdue calculated?", timestamp: "1" },
    {
      store,
      data,
      pepper: PEPPER,
      writeMode: "dry-run",
      conversationalAdapter: adapter,
      resolveIdentityByEmail: async () => null,
      sendOtpEmail: async () => true,
      nowMs: () => NOW,
    }
  );

  assert.equal(res.status, 200);
  assert.equal(round1Mode, "ANY");
  assert.ok(declaredToolNames.includes("lookup_program_knowledge"));
  assert.equal(res.reply?.kind, "text");
  if (res.reply?.kind === "text") {
    assert.ok(!res.reply.body.includes("*"));
    assert.ok(!res.reply.body.includes("lookup_program_knowledge"));
    assert.match(res.reply.body, /3 days/);
    assert.match(res.reply.body, /7 days/);
  }
});
