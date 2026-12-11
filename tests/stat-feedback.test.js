import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {parse} from "parse5";
import {localPatch, statValueTarget} from "../src/rules.js";
import {patchSource} from "../supabase/functions/_shared/source.js";

const value = {dataset:{eid:"stat-2-value",kind:"stat-value"}};
const stat = {dataset:{eid:"stat-2",kind:"stat"},querySelector:() => value};
const command = "change the value to 100%";

test("a value command targets the number from either the card or the value", () => {
  const expected = [{target:"stat-2-value",text:"100%"}];
  assert.deepEqual(localPatch(command,stat),expected);
  assert.deepEqual(localPatch(command,value),expected);
  assert.equal(statValueTarget(command,stat),value);
});

test("a compound command goes to the model with the value target", () => {
  const compound = command + " and add a shadow";
  assert.equal(localPatch(compound,stat),null);
  assert.equal(statValueTarget(compound,stat),value);
});

test("the source patch replaces the value and preserves the unit label", () => {
  const source = readFileSync(new URL("../public/northwind.html",import.meta.url),"utf8");
  const updated = patchSource(source,[localPatch(command,stat)],{
    parse,
    parseCss:() => assert.fail("A text edit should never parse CSS."),
    generateCss:() => assert.fail("A text edit should never generate CSS."),
    supports:() => assert.fail("A text edit should never validate CSS.")
  });
  assert.equal(updated,source.replace(">99.99%</b>",">100%</b>"));
});
