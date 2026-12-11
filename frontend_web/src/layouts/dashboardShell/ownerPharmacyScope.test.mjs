import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("./ownerPharmacyScope.ts", import.meta.url), "utf8");
const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const exports = {};
new Function("exports", output)(exports);
const { classifyOwnedPharmacyIds, selectOverviewPharmacies } = exports;

test("header and owner overview can find historic ownership evidence without promoting a delegate", () => {
  const ids = classifyOwnedPharmacyIds({
    memberships: [
      { role: "OWNER", pharmacy_id: 102 },
      { role: "pharmacy_owner", pharmacy: { id: "103" } },
      { role: "CONTACT", is_pharmacy_owner: true, pharmacyId: "104" },
      { role: "MANAGER", pharmacy_id: 205 },
      { role: "OWNER", pharmacy_id: true },
    ],
    owned_pharmacies: [{ id: 105 }],
    owner_pharmacies: [{ id: "106" }],
    pharmacies: [{ id: 205 }],
  }, [
    { admin_level: "OWNER", pharmacy_id: 101 },
    { admin_level: "OWNER", pharmacy_id: 108, is_active: false },
    { admin_level: "ROSTER_MANAGER", pharmacy_id: 205 },
  ]);
  assert.deepEqual([...ids].sort(), [101, 102, 103, 104, 105, 106]);
  const authorized = [{ id: 101 }, { id: "102" }, { id: 105 }, { id: 205 }];
  assert.deepEqual(selectOverviewPharmacies(authorized, ids, null).map(row => row.id), [101, "102", 105]);
  assert.deepEqual(selectOverviewPharmacies(authorized, ids, 205).map(row => row.id), [205]);
  assert.deepEqual(selectOverviewPharmacies(authorized, ids, 106), []);
});
test("unclassified accessible locations do not become owner locations", () => {
  const authorized = [{ id: 205 }];
  assert.deepEqual(selectOverviewPharmacies(authorized, classifyOwnedPharmacyIds(null, []), null), []);
});
