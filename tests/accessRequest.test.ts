import test from "node:test";
import assert from "node:assert/strict";
import {
  formatSheetSummaryBadge,
  validateAccessRequestPayload,
} from "../lib/auth/accessRequest.ts";

test("validateAccessRequestPayload rejects missing role, state, sheet choice, and service accounts", () => {
  // Missing role
  const noRole = validateAccessRequestPayload({
    fullName: "Asha Sharma",
    email: "asha@allianceindia.org",
    stateCode: "GJ",
    requestedSheets: ["SPM_ME"],
    accessLevel: "Editor",
  });
  assert.equal(noRole.ok, false);

  // Missing state for SPM
  const noState = validateAccessRequestPayload({
    fullName: "Asha Sharma",
    email: "asha@allianceindia.org",
    role: "SPM",
    stateCode: "",
    requestedSheets: ["SPM_ME"],
    accessLevel: "Editor",
  });
  assert.equal(noState.ok, false);

  // Invalid state code for M&E
  const badState = validateAccessRequestPayload({
    fullName: "Ravi Patel",
    email: "ravi@partner.org",
    role: "M&E",
    stateCode: "ZZ",
    requestedSheets: ["PC"],
    accessLevel: "Viewer",
  });
  assert.equal(badState.ok, false);

  // Empty requestedSheets
  const noSheets = validateAccessRequestPayload({
    fullName: "Asha Sharma",
    email: "asha@allianceindia.org",
    role: "SPM",
    stateCode: "GJ",
    requestedSheets: [],
    accessLevel: "Editor",
  });
  assert.equal(noSheets.ok, false);

  // Service account excluded
  const sa = validateAccessRequestPayload({
    fullName: "Bot SA",
    email: "medical-migration-sa@medical-migration.iam.gserviceaccount.com",
    role: "PM",
    requestedSheets: ["SPM_ME", "PC"],
    accessLevel: "Editor",
  });
  assert.equal(sa.ok, false);
});

test("validateAccessRequestPayload locks PM scope to ALL regardless of provided stateCode", () => {
  const res = validateAccessRequestPayload({
    fullName: "National PM",
    email: "pm@allianceindia.org",
    role: "PM",
    stateCode: "GJ",
    requestedSheets: ["SPM_ME", "PC"],
    accessLevel: "Editor",
    justification: "National oversight",
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.data.role, "PM");
    assert.equal(res.data.stateCode, "ALL");
    assert.deepEqual(res.data.requestedSheets, ["SPM_ME", "PC"]);
    assert.equal(res.data.sheetSummary, "Sheet A + B");
    assert.equal(res.data.accessLevel, "Editor");
  }
});

test("validateAccessRequestPayload accepts valid SPM_ME, PC, and combined payloads with summary badges", () => {
  const aOnly = validateAccessRequestPayload({
    fullName: "Kiran Verma",
    email: "kiran@allianceindia.org",
    role: "SPM",
    stateCode: "mh",
    requestedSheets: ["SPM_ME"],
    accessLevel: "Editor",
  });
  assert.equal(aOnly.ok, true);
  if (aOnly.ok) {
    assert.equal(aOnly.data.stateCode, "MH");
    assert.equal(aOnly.data.sheetSummary, "Sheet A only");
  }

  const bOnly = validateAccessRequestPayload({
    fullName: "Meena Rao",
    email: "meena@partner-ngo.org",
    role: "M&E",
    stateCode: "jk",
    requestedSheets: ["PC"],
    accessLevel: "Viewer",
  });
  assert.equal(bOnly.ok, true);
  if (bOnly.ok) {
    assert.equal(bOnly.data.stateCode, "JK");
    assert.equal(bOnly.data.accessLevel, "Viewer");
    assert.equal(bOnly.data.sheetSummary, "Sheet B only");
  }

  const bothDeduped = validateAccessRequestPayload({
    fullName: "Suresh Nair",
    email: "suresh@allianceindia.org",
    role: "SPM",
    stateCode: "GA",
    requestedSheets: ["SPM_ME", "PC"],
  });
  assert.equal(bothDeduped.ok, true);
  if (bothDeduped.ok) {
    assert.equal(bothDeduped.data.accessLevel, "Editor");
    assert.equal(bothDeduped.data.sheetSummary, "Sheet A + B");
  }

  assert.equal(formatSheetSummaryBadge(["SPM_ME"]), "Sheet A only");
  assert.equal(formatSheetSummaryBadge(["PC"]), "Sheet B only");
  assert.equal(formatSheetSummaryBadge(["SPM_ME", "PC"]), "Sheet A + B");
  assert.equal(formatSheetSummaryBadge([]), "");
});
