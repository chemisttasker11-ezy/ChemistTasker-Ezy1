import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const { outputText } = ts.transpileModule(
  readFileSync(new URL("./dashboardSidebarTone.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS } },
);
const exports = {};
new Function("exports", outputText)(exports);
const { dashboardSidebarTone, SIDEBAR_INK_ACCENT } = exports;

test("related destinations have the same brand tone across roles and pharmacy scopes", () => {
  for (const route of [
    "/dashboard/owner/manage-pharmacies/roster",
    "/dashboard/admin/12/manage-pharmacies/roster?workspace=internal&pharmacy_id=12",
    "/dashboard/pharmacist/shifts/roster/",
    "/dashboard/workforce/timesheets",
  ]) assert.equal(dashboardSidebarTone(route), "cyan");
  assert.equal(dashboardSidebarTone("/dashboard/organization/chat"), "blue");
  assert.equal(dashboardSidebarTone("/dashboard/owner/manage-pharmacies"), "blue");
  assert.equal(dashboardSidebarTone("/dashboard/owner/invoice"), "magenta");
  assert.equal(dashboardSidebarTone("/dashboard/owner/shift-center/confirmed"), "violet");
});

test("a shared route can distinguish a publishing shortcut and does not colour Logout", () => {
  assert.equal(dashboardSidebarTone("/dashboard/pharmacist/interests?pharmacy_id=9&publish_availability=1"), "cyan");
  assert.equal(dashboardSidebarTone("/dashboard/pharmacist/interests"), "magenta");
  assert.equal(dashboardSidebarTone("/dashboard/owner/logout"), "neutral");
  assert.equal(dashboardSidebarTone("/dashboard/new-destination"), "violet");
});

test("the four brand silhouettes have a distinct contrasting accent; Logout is never filled", () => {
  const tones = ["violet", "blue", "cyan", "magenta"];
  assert.deepEqual(Object.keys(SIDEBAR_INK_ACCENT).sort(), [...tones].sort());
  for (const tone of tones) {
    assert.ok(tones.includes(SIDEBAR_INK_ACCENT[tone]));
    assert.notEqual(SIDEBAR_INK_ACCENT[tone], tone);
  }
  assert.equal(SIDEBAR_INK_ACCENT.neutral, undefined);
});
