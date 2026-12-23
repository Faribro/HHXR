import test from "node:test";
import assert from "node:assert/strict";
import {
  FACILITY_TYPE_CHOICES,
  HIV_STATUS_CHOICES,
  INMATE_TYPE_CHOICES,
  REFERRAL_ART_STATUS_CHOICES,
  SCREENING_RESULT_CHOICES,
  SEX_CHOICES,
  SPM_LINELIST_COLUMNS,
  SPM_SECTIONS,
  TB_DIAGNOSED_CHOICES,
  TB_TYPE_CHOICES,
  getSectionCompletion,
  isoToDmyFull,
  isoToDmyShort,
  serializeToFollowUpPayload,
  type SpmLinelistFormValues,
} from "../lib/spmLinelistSchema.ts";

function makeBlankValues(): SpmLinelistFormValues {
  return {
    staffName: "",
    state: "",
    district: "",
    facilityName: "",
    facilityType: "",
    screeningDate: "",
    uniqueId: "",
    inmateName: "",
    inmateType: "",
    guardianName: "",
    dob: "",
    age: "",
    sex: "",
    contactNumber: "",
    address: "",
    cxrResult: "",
    symptoms10s: [],
    pastTbHistory: "",
    referralDate: "",
    referredFacility: "",
    tbDiagnosed: "Pending",
    tbDiagnosedDate: "",
    tbType: "",
    attStartDate: "",
    attCompletionDate: "",
    nikshayAbhaId: "",
    registrationDate: "",
    hivStatus: "",
    referralArtStatus: "",
    artNumber: "",
    remarks: "",
    additionalNotes: "",
  };
}

test("SPM_LINELIST_COLUMNS defines all 32 canonical columns across 6 sections", () => {
  assert.equal(SPM_LINELIST_COLUMNS.length, 32);
  assert.equal(SPM_SECTIONS.length, 6);
  const uniqueKeys = new Set(SPM_LINELIST_COLUMNS.map((c) => c.key));
  assert.equal(uniqueKeys.size, 32);

  assert.deepEqual(FACILITY_TYPE_CHOICES, ["Prison", "OCS", "JH CCI", "Drug Rehab", "Others"]);
  assert.deepEqual(INMATE_TYPE_CHOICES, ["Under Trial", "Convicted", "Other"]);
  assert.deepEqual(SEX_CHOICES, ["Male", "Female", "TG"]);
  assert.deepEqual(SCREENING_RESULT_CHOICES, ["Suspected TB Case", "Normal"]);
  assert.deepEqual(TB_DIAGNOSED_CHOICES, ["Yes", "No", "Pending"]);
  assert.deepEqual(TB_TYPE_CHOICES, ["P", "EP"]);
  assert.deepEqual(HIV_STATUS_CHOICES, ["Positive", "Negative", "Unknown"]);
  assert.deepEqual(REFERRAL_ART_STATUS_CHOICES, ["Pre ART", "On ART"]);
});

test("getSectionCompletion reports unupdated, partial, and complete with conditional skips", () => {
  const blank = makeBlankValues();

  // Blank ATT section -> unupdated (triggers light red)
  const attBlank = getSectionCompletion("att", blank);
  assert.equal(attBlank.status, "unupdated");
  assert.equal(attBlank.filledCount, 0);
  assert.equal(attBlank.totalCount, 4);

  // Referral & Dx with Pending TB -> unupdated, skips tbDiagnosedDate & tbType
  const refBlank = getSectionCompletion("referral_dx", blank);
  assert.equal(refBlank.status, "unupdated");
  assert.equal(refBlank.totalCount, 3);

  // Partial screening
  const partialScreening = getSectionCompletion("screening", {
    ...blank,
    cxrResult: "Normal",
  });
  assert.equal(partialScreening.status, "partial");
  assert.equal(partialScreening.filledCount, 1);
  assert.equal(partialScreening.totalCount, 3);

  // Complete screening
  const completeScreening = getSectionCompletion("screening", {
    ...blank,
    cxrResult: "Normal",
    symptoms10s: ["Fever"],
    pastTbHistory: "No",
  });
  assert.equal(completeScreening.status, "complete");

  // HIV Negative skips referralArtStatus & artNumber
  const hivNegComplete = getSectionCompletion("hiv_notes", {
    ...blank,
    hivStatus: "Negative",
    remarks: "OK",
    additionalNotes: "None",
  });
  assert.equal(hivNegComplete.status, "complete");
  assert.equal(hivNegComplete.totalCount, 3);
});

test("date helpers and serializeToFollowUpPayload preserve live PATCH contract", () => {
  assert.equal(isoToDmyShort("2026-02-18"), "18/02/26");
  assert.equal(isoToDmyFull("2026-02-18"), "18/02/2026");

  const payload = serializeToFollowUpPayload(
    {
      ...makeBlankValues(),
      referralDate: "2026-02-18",
      referredFacility: "DTC Gwalior",
      tbDiagnosed: "Yes",
      tbDiagnosedDate: "2026-02-19",
      tbType: "P",
      attStartDate: "2026-02-20",
      nikshayAbhaId: "NK-123",
      hivStatus: "Positive",
      referralArtStatus: "On ART",
      artNumber: "ART-99",
      remarks: "Followed up",
      additionalNotes: "Stable",
    },
    {
      stateCode: "MP",
      inmateId: "MP-2026-02-0435",
      spmSheetRowIndex: 34,
      spmTabName: "SPM Linelist",
    }
  );

  assert.equal(payload.stateCode, "MP");
  assert.equal(payload.referralStatus, "Referred");
  assert.equal(payload.tbDiagnosed, "Yes");
  assert.equal(payload.tbType, "P");
  assert.equal(payload.tbTreatmentDate, "2026-02-20");
  assert.equal(payload.nikshayId, "NK-123");
  assert.equal(payload.artStatus, "On ART");
  assert.equal(payload.artNumber, "ART-99");
});
