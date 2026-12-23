import test from "node:test";
import assert from "node:assert/strict";
import {
  BLANK_LABEL,
  countActiveColumnFilters,
  getColumnFacetValue,
  getFacetedOptions,
  getRowHighlightTier,
  matchesColumnFilters,
  type FilterableInmateLike,
} from "../lib/linelistFilters.ts";

const sampleRows: FilterableInmateLike[] = [
  {
    inmateId: "MP-2026-02-0412",
    patientName: "Rakesh Yadav",
    age: "38",
    sex: "M",
    prisonFacility: "Central Jail Indore",
    cxrResult: "Normal",
    isPresumptive: false,
    isReferred: false,
    referralFacility: "",
    testResult: "",
    diagnosisResult: "",
    isTbDiagnosed: false,
    isHivPositive: false,
    isTbTreatmentInitiated: false,
    isArtInitiated: false,
    derivedStatus: "completed",
  },
  {
    inmateId: "MP-2026-02-0435",
    patientName: "Sunita Bai",
    age: "44",
    sex: "F",
    prisonFacility: "District Jail Gwalior",
    cxrResult: "Presumptive",
    isPresumptive: true,
    isReferred: true,
    referralFacility: "DTC Gwalior",
    testResult: "TB Positive",
    diagnosisResult: "TB+",
    isTbDiagnosed: true,
    isHivPositive: false,
    isTbTreatmentInitiated: false,
    isArtInitiated: false,
    derivedStatus: "pending_treatment",
  },
  {
    inmateId: "MP-2026-02-0489",
    patientName: "Manoj Kumar",
    age: "32",
    sex: "M",
    prisonFacility: "Central Jail Jabalpur",
    cxrResult: "Presumptive",
    isPresumptive: true,
    isReferred: true,
    referralFacility: "DTC Jabalpur",
    testResult: "TB Positive",
    diagnosisResult: "TB+ & HIV+",
    isTbDiagnosed: true,
    isHivPositive: true,
    isTbTreatmentInitiated: true,
    isArtInitiated: true,
    derivedStatus: "completed",
  },
  {
    inmateId: "MP-2026-02-0578",
    patientName: "Abdul Rahim",
    age: "29",
    sex: "M",
    prisonFacility: "District Jail Ujjain",
    cxrResult: "Presumptive",
    isPresumptive: true,
    isReferred: false,
    referralFacility: "",
    testResult: "Pending",
    diagnosisResult: "",
    isTbDiagnosed: false,
    isHivPositive: false,
    isTbTreatmentInitiated: false,
    isArtInitiated: false,
    derivedStatus: "pending_referral",
  },
];

test("getColumnFacetValue normalizes all 9 columns including (Blank / —)", () => {
  const [normal, tbPend, coInf, refPend] = sampleRows;
  assert.equal(getColumnFacetValue(normal, "inmateId"), "MP-2026-02-0412");
  assert.equal(getColumnFacetValue(normal, "patient"), "Rakesh Yadav (38 M)");
  assert.equal(getColumnFacetValue(normal, "facility"), "Central Jail Indore");
  assert.equal(getColumnFacetValue(normal, "stage"), "Screened Only");
  assert.equal(getColumnFacetValue(normal, "screening"), "Normal");
  assert.equal(getColumnFacetValue(normal, "referral"), BLANK_LABEL);
  assert.equal(getColumnFacetValue(normal, "diagnosis"), BLANK_LABEL);
  assert.equal(getColumnFacetValue(normal, "tbTx"), BLANK_LABEL);
  assert.equal(getColumnFacetValue(normal, "art"), BLANK_LABEL);

  assert.equal(getColumnFacetValue(tbPend, "screening"), "Suspected TB");
  assert.equal(getColumnFacetValue(tbPend, "diagnosis"), "TB+");
  assert.equal(getColumnFacetValue(tbPend, "tbTx"), "Pending");

  assert.equal(getColumnFacetValue(coInf, "diagnosis"), "TB+ & HIV+");
  assert.equal(getColumnFacetValue(coInf, "tbTx"), "Initiated");
  assert.equal(getColumnFacetValue(coInf, "art"), "Initiated");
  assert.equal(getColumnFacetValue(coInf, "stage"), "ART Initiated");

  assert.equal(getColumnFacetValue(refPend, "referral"), "Pending");
  assert.equal(getColumnFacetValue(refPend, "stage"), "Pending Referral");
});

test("matchesColumnFilters enforces OR within column and AND across columns", () => {
  const filters = {
    facility: ["Central Jail Indore", "District Jail Gwalior"],
    screening: ["Suspected TB"],
  };
  const matched = sampleRows.filter((r) => matchesColumnFilters(r, filters));
  assert.deepEqual(
    matched.map((r) => r.inmateId),
    ["MP-2026-02-0435"]
  );
  assert.equal(countActiveColumnFilters(filters), 2);
  assert.equal(countActiveColumnFilters({ facility: [] }), 0);
});

test("getFacetedOptions computes counts excluding own column and keeps blank last", () => {
  const opts = getFacetedOptions(sampleRows, "diagnosis", {
    screening: ["Suspected TB"],
  });
  assert.equal(opts[opts.length - 1].value, BLANK_LABEL);
  const tbOpt = opts.find((o) => o.value === "TB+");
  const blankOpt = opts.find((o) => o.value === BLANK_LABEL);
  assert.equal(tbOpt?.count, 1);
  assert.equal(blankOpt?.count, 1); // Abdul Rahim is Suspected TB with blank Dx
});

test("getRowHighlightTier prioritizes ART > TB Tx > Diagnosed > Suspected > Screened", () => {
  const [normal, tbPend, coInf, refPend] = sampleRows;
  assert.equal(getRowHighlightTier(normal).tier, "screened");
  assert.equal(getRowHighlightTier(normal).stripeColor, "#1E3A8A");

  assert.equal(getRowHighlightTier(refPend).tier, "suspected");
  assert.equal(getRowHighlightTier(refPend).stripeColor, "#D97706");

  assert.equal(getRowHighlightTier(tbPend).tier, "diagnosed");
  assert.equal(getRowHighlightTier(tbPend).stripeColor, "#DC2626");

  const tbStartedOnly: FilterableInmateLike = {
    ...tbPend,
    isTbTreatmentInitiated: true,
  };
  assert.equal(getRowHighlightTier(tbStartedOnly).tier, "tb_tx");
  assert.equal(getRowHighlightTier(tbStartedOnly).stripeColor, "#0EA5E9");

  assert.equal(getRowHighlightTier(coInf).tier, "art");
  assert.equal(getRowHighlightTier(coInf).stripeColor, "#16A34A");
});
