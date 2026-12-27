import test from "node:test";
import assert from "node:assert/strict";
import {app} from "../helpers/app.js";

// [what it represents, value, unit, range as printed, label from the AI, label that must be shown]
const cases = [
  ["Low haemoglobin", "9.8", "g/dL", "12.0 - 15.0", "low", "low"],
  ["AI calls a low value normal", "9.8", "g/dL", "12.0 - 15.0", "normal", "low"],
  ["AI calls a normal value high", "98", "mg/dL", "70-100", "high", "normal"],
  ["En dash in range", "118", "mg/dL", "70–100", "high", "high"],
  ["'to' in range", "5.0", "mEq/L", "3.5 to 5.1", "normal", "normal"],
  ["Range with unit after it", "98", "mg/dL", "70-100 mg/dL", "normal", "normal"],
  ["Range in brackets", "9.8", "g/dL", "(12.0-15.0)", "low", "low"],
  ["Lower limit is inside", "12.0", "g/dL", "12.0-15.0", "normal", "normal"],
  ["Upper limit is inside", "15.0", "g/dL", "12.0-15.0", "normal", "normal"],
  ["Printed H flag", "250 H", "mg/dL", "70-140", "high", "high"],
  ["Printed star flag", "9.8*", "g/dL", "12-15", "low", "low"],
  ["Indian commas", "1,20,000", "/cumm", "1,50,000 - 4,50,000", "low", "low"],
  ["Western commas", "250,000", "/uL", "150,000-450,000", "normal", "normal"],
  ["Less than", "250", "mg/dL", "< 200", "high", "high"],
  ["Exactly at a 'less than' limit is not below it", "200", "mg/dL", "< 200", "high", "high"],
  ["Exactly at an 'up to' limit is inside", "40", "U/L", "Up to 40", "normal", "normal"],
  ["Greater than", "35", "mg/dL", "> 40", "low", "low"],
  ["Exactly at a 'more than' limit is not above it", "40", "mg/dL", "> 40", "low", "low"],
  ["Very high value is still judged", "4200", "ng/L", "0 - 14", "high", "high"],
  ["Very low TSH is still judged", "0.01", "mIU/L", "0.4 - 4.0", "low", "low"],
  // The code must not judge these; the AI's label is kept.
  ["Lakh value, full-number range", "1.85", "lakh/cumm", "150000 - 450000", "normal", "normal"],
  ["Full-number value, lakh range", "185000", "/cumm", "1.5 - 4.5 lakh", "normal", "normal"],
  ["10^3 value, full-number range", "7.2", "10^3/uL", "4000 - 11000", "normal", "normal"],
  ["Lakh value and lakh range is judged", "0.9", "lakh/cumm", "1.5 - 4.5 lakh", "low", "low"],
  ["Prediabetes band is not a normal range", "6.0", "%", "5.7 - 6.4 Prediabetic", "high", "high"],
  ["Borderline band is not a normal range", "220", "mg/dL", "200 - 239 Borderline high", "high", "high"],
  ["Deficiency band is not a normal range", "14", "ng/mL", "10 - 20 Deficient", "low", "low"],
  ["Several bands", "110", "mg/dL", "Normal: <100, Prediabetes 100-125", "high", "high"],
  ["Male and female ranges", "12.5", "g/dL", "M: 13-17 F: 12-15", "normal", "normal"],
  ["Two ranges, suffix labels", "12.5", "g/dL", "13-17 (M), 12-15 (F)", "normal", "normal"],
  ["Two unit systems", "118", "mg/dL", "3.9-5.6 mmol/L (70-100 mg/dL)", "high", "high"],
  ["Value below detection limit", "<0.01", "mIU/L", "0.4-4.0", "low", "low"],
  ["Microscopy count range as value", "8-10", "/hpf", "0-5", "high", "high"],
  ["Positive / negative result", "Positive", "", "Negative", "abnormal", "abnormal"],
  ["Comma used as a decimal point", "9,8", "g/dL", "12.0-15.0", "low", "low"],
  ["No range printed", "5", "mg/dL", "", "unknown", "unknown"],
  ["Reversed range is ignored", "5", "", "10-2", "unknown", "unknown"],
  ["Unexpected label from the AI", "abc", "", "", "SEVERE!!", "unknown"],
  ["Missing value", null, null, null, null, "unknown"],
];
for (const [name, value, unit, range, status, want] of cases)
  test(`${name}: ${value} ${unit} vs "${range}"`, () => assert.equal(app.judge({value, unit, range, status}).status, want));

test("marker sits on the correct side of the green zone and stays on the bar", () => {
  for (const [value, range, side] of [["9.8", "12-15", "low"], ["13", "12-15", "in"], ["900", "12-15", "high"], ["0", "< 200", "in"], ["900", "< 200", "high"], ["1", "> 40", "low"], ["5", "> 0", "in"]]) {
    const [from, to, pos] = app.judge({value, range}).bar;
    assert.ok(pos >= 0 && pos <= 100 && Number.isFinite(pos));
    assert.equal(pos < from ? "low" : pos > to ? "high" : "in", side, `${value} vs ${range}`);
  }
});
test("a disagreement between the AI and the arithmetic is flagged", () => {
  assert.equal(app.judge({value: "9.8", range: "12-15", status: "normal"}).mismatch, true);
  assert.ok(!app.judge({value: "9.8", range: "12-15", status: "low"}).mismatch);
  assert.ok(!app.judge({value: "9.8", range: "12-15", status: "abnormal"}).mismatch);
});
