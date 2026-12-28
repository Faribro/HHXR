/**
 * HHXR SAMADHAAN — Least-Privilege Sheet Sync Baseline Template (V8)
 * Scope strictly limited to spreadsheets.currentonly.
 */

function hhxrHealthCheck() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return {
    ok: true,
    sheetTitle: ss ? ss.getName() : "",
    checkedAtIso: new Date().toISOString(),
  };
}
