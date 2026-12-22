import test from "node:test";
import assert from "node:assert/strict";
import {
  appendAuditStamp,
  buildHeaderMap,
  columnIndexToLetter,
  deriveClinicalStatus,
  detectHeaderAndDataRows,
  getCellValue,
  mapTbType,
  normalizeCompositeJoinKey,
  normalizeInmateId,
  resolveHeaderRef,
  WHITELISTED_SPM_WRITE_FIELDS,
} from "../lib/clinicalMapper.ts";
import {
  formatAuditTimestampIst,
  formatMonthFull,
  formatMonthShort,
  formatOrdinalDate,
  parseToIsoDate,
} from "../lib/dateUtils.ts";
import {
  classifyByMetadata,
  isMonthlyTabName,
  isSpmLinelistTabName,
} from "../lib/driveDiscovery.ts";

test("columnIndexToLetter converts 0-based indices accurately", () => {
  assert.equal(columnIndexToLetter(0), "A");
  assert.equal(columnIndexToLetter(25), "Z");
  assert.equal(columnIndexToLetter(26), "AA");
  assert.equal(columnIndexToLetter(27), "AB");
});

test("parseToIsoDate handles DD/MM/YY, DD/MM/YYYY, DDMMYYYY, YYYY-MM-DD, and Excel serials", () => {
  assert.equal(parseToIsoDate("16/01/26"), "2026-01-16");
  assert.equal(parseToIsoDate("24/06/26"), "2026-06-24");
  assert.equal(parseToIsoDate("26/02/2026"), "2026-02-26");
  assert.equal(parseToIsoDate("18022026"), "2026-02-18");
  assert.equal(parseToIsoDate("2026-02-18"), "2026-02-18");
  assert.equal(parseToIsoDate("46071"), "2026-02-18");
  assert.equal(parseToIsoDate(""), "");
});

test("formatOrdinalDate and formatMonthShort match MoHFW UI spec", () => {
  assert.equal(formatOrdinalDate("2026-01-01"), "1st Jan'26");
  assert.equal(formatOrdinalDate("2026-02-02"), "2nd Feb'26");
  assert.equal(formatOrdinalDate("2026-02-03"), "3rd Feb'26");
  assert.equal(formatOrdinalDate("2026-02-18"), "18th Feb'26");
  assert.equal(formatMonthShort("2026-02"), "Feb' 26");
  assert.equal(formatMonthFull("2026-02"), "February 2026");
});

test("detectHeaderAndDataRows finds Row 2 headers, skips Row 3 numeric index, and keeps exact row numbers", () => {
  const sheetValues = [
    ["SCREENING & DEMOGRAPHICS", "", "", "", "", ""],
    ["Name of the Staff", "Facility Name", "Date of Screening - CH-x ray (dd/mm/yy)", "Unique ID", "Inmate Name", "Chest x ray Result (Suspected TB Case / Normal)"],
    ["1", "2", "3", "4", "5", "6"],
    ["Staff A", "Central Jail Bhopal", "16/01/26", "MP-001", "Sunita Bai", "Suspected TB Case"],
    ["Staff B", "Central Jail Indore", "24/06/26", "MP-002", "Rakesh Yadav", "Normal"],
  ];

  const detected = detectHeaderAndDataRows(sheetValues);
  assert.equal(detected.headerSheetRow, 2);
  assert.equal(detected.skippedIndexRow, true);
  assert.equal(detected.rows.length, 2);
  assert.equal(detected.rows[0].sheetRowIndex, 4);
  assert.equal(detected.rows[1].sheetRowIndex, 5);

  const map = buildHeaderMap(detected.headers);
  assert.equal(getCellValue(detected.rows[0].row, map, "inmateId"), "MP-001");
  assert.equal(getCellValue(detected.rows[0].row, map, "cxrResult"), "Suspected TB Case");
  assert.equal(resolveHeaderRef(map, "cxrDate")?.colLetter, "C");
});

test("buildHeaderMap resolves exact live PC & SPM Linelist aliases", () => {
  const headers = [
    "Unique ID",
    "Inmate Name",
    "Facility Name",
    "Date of Screening - CH-x ray (dd/mm/yy)",
    "Chest x ray Result (Suspected TB Case / Normal)",
    "TB diagnosed (Y/N)",
    "Type of TB Diagnosed (P/EP)",
    "Date of starting ATT (dd/mm/yyyy)",
    "HIV Status (Positive/Negative/Unknown)",
    "Status at Time of Referral (Pre ART / On ART)",
    "ART Number (if on ART at the time of referral)",
    "NIKSHAY/ABHA ID",
    "Additional Notes",
  ];
  const map = buildHeaderMap(headers);
  assert.equal(resolveHeaderRef(map, "inmateId")?.colLetter, "A");
  assert.equal(resolveHeaderRef(map, "tbDiagnosed")?.colLetter, "F");
  assert.equal(resolveHeaderRef(map, "tbType")?.colLetter, "G");
  assert.equal(resolveHeaderRef(map, "tbTreatmentDate")?.colLetter, "H");
  assert.equal(resolveHeaderRef(map, "hivStatus")?.colLetter, "I");
  assert.equal(resolveHeaderRef(map, "artStatus")?.colLetter, "J");
  assert.equal(resolveHeaderRef(map, "artNumber")?.colLetter, "K");
  assert.equal(resolveHeaderRef(map, "nikshayId")?.colLetter, "L");
  assert.equal(resolveHeaderRef(map, "additionalNotes")?.colLetter, "M");
  assert.equal(mapTbType("P"), "Pulmonary");
  assert.equal(mapTbType("EP"), "Extra-Pulmonary");
  assert.equal(normalizeInmateId("mp 2026-02-0435"), "MP2026-02-0435");
  assert.equal(
    normalizeCompositeJoinKey("Sunita Bai", "District Jail Gwalior", "2026-02-18"),
    "sunitabai|districtjailgwalior|20260218"
  );
});

test("classifyByMetadata detects SPM Linelist & multi-tab PC trackers accurately", () => {
  assert.equal(isSpmLinelistTabName("SPM Linelist"), true);
  assert.equal(isMonthlyTabName("Jan 26"), true);
  assert.equal(isMonthlyTabName("Feb 26"), true);
  assert.equal(isMonthlyTabName("Summary"), false);

  assert.equal(
    classifyByMetadata({
      sheetName: "Madhya Pradesh",
      tabNames: ["Summary", "SPM Linelist"],
      stateName: "Madhya Pradesh",
    }),
    "spm"
  );
  assert.equal(
    classifyByMetadata({
      sheetName: "Patient_Linelist_TB_MP",
      tabNames: ["Jan 26", "Feb 26", "Mar 26"],
      stateName: "Madhya Pradesh",
    }),
    "pc"
  );
  assert.equal(
    classifyByMetadata({
      sheetName: "Workbook B",
      row1Banner: "SPM & M&E TRACKER — 2026",
    }),
    "spm"
  );
  assert.equal(
    classifyByMetadata({
      sheetName: "Workbook A",
      row1Banner: "SCREENING & DEMOGRAPHICS",
    }),
    "pc"
  );
});

test("deriveClinicalStatus treats Suspected Tb Case as presumptive and Y/Yes as TB+", () => {
  const suspected = deriveClinicalStatus({
    cxrResult: "Suspected Tb Case",
    referralStatus: "",
    referralFacility: "",
    testResult: "",
    hivStatus: "",
    tbTreatmentStatus: "",
    tbTreatmentDate: "",
    artStatus: "",
    artDate: "",
  });
  assert.equal(suspected.isPresumptive, true);
  assert.equal(suspected.derivedStatus, "pending_referral");
  assert.equal(suspected.nextStep, "referral");

  const diagYes = deriveClinicalStatus({
    cxrResult: "Suspected TB Case",
    referralStatus: "Referred",
    referralFacility: "DTC Gwalior",
    testResult: "Y",
    hivStatus: "Negative",
    tbTreatmentStatus: "",
    tbTreatmentDate: "",
    artStatus: "",
    artDate: "",
  });
  assert.equal(diagYes.isTbDiagnosed, true);
  assert.equal(diagYes.derivedStatus, "pending_treatment");

  // ATT-initiated row with blank TB diagnosed (Y/N) must imply isTbDiagnosed=true (never >100% linkage)
  const attImplied = deriveClinicalStatus({
    cxrResult: "Suspected TB Case",
    referralStatus: "Referred",
    referralFacility: "DTC Bhopal",
    testResult: "",
    hivStatus: "Negative",
    tbTreatmentStatus: "",
    tbTreatmentDate: "2026-02-20",
    artStatus: "",
    artDate: "",
  });
  assert.equal(attImplied.isTbTreatmentInitiated, true);
  assert.equal(attImplied.isTbDiagnosed, true);
});

test("WHITELISTED_SPM_WRITE_FIELDS excludes PC intake and appendAuditStamp formats cleanly", () => {
  assert.equal(WHITELISTED_SPM_WRITE_FIELDS.has("inmateId"), false);
  assert.equal(WHITELISTED_SPM_WRITE_FIELDS.has("patientName"), false);
  assert.equal(WHITELISTED_SPM_WRITE_FIELDS.has("cxrDate"), false);
  assert.equal(WHITELISTED_SPM_WRITE_FIELDS.has("cxrResult"), false);
  assert.equal(WHITELISTED_SPM_WRITE_FIELDS.has("prisonFacility"), false);

  assert.equal(WHITELISTED_SPM_WRITE_FIELDS.has("tbDiagnosed"), true);
  assert.equal(WHITELISTED_SPM_WRITE_FIELDS.has("additionalNotes"), true);

  const ts = formatAuditTimestampIst(new Date("2026-12-22T11:45:00Z"));
  assert.match(ts, /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2} IST$/);
  const stamped = appendAuditStamp("Initial note", "spm.mp@allianceindia.org", ts);
  assert.equal(stamped, `Initial note\n[Updated by spm.mp@allianceindia.org | ${ts}]`);
});
