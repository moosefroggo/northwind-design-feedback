import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {parse} from "parse5";
import {metricRowRedesign, metricRowRequest, selectedMetricRow} from "../src/metric-row.js";
import {patchSource} from "../supabase/functions/_shared/source.js";

function card(id,top) {
  return {
    dataset:{eid:id},
    matches:() => true,
    getBoundingClientRect:() => ({top,bottom:top+90,height:90}),
    querySelector:() => ({dataset:{eid:id.replace(/-card$/,"-value")}})
  };
}
const active = card("layout-active-card",100);
const conversion = card("layout-conversion-card",102);
const retention = card("layout-retention-card",210);
const grid = {children:[active,conversion,retention]};
const selectedValue = {closest:() => conversion};
const source = readFileSync(new URL("../public/layout.html",import.meta.url),"utf8");

test("a selected value resolves to the physical row rather than the full grid", () => {
  assert.deepEqual(metricRowRequest("Redesign the entire row."),{custom:false});
  assert.deepEqual(metricRowRequest("Restyle this row with more contrast."),{custom:true});
  assert.deepEqual(selectedMetricRow(selectedValue,grid),[active,conversion]);
  assert.deepEqual(selectedMetricRow({closest:() => null},grid),[]);
});

test("the row redesign only patches the selected cards and their stat values", () => {
  const patch = metricRowRedesign(selectedMetricRow(selectedValue,grid));
  assert.deepEqual(patch.map((operation) => operation.target),[
    "layout-active-card","layout-active-value","layout-conversion-card","layout-conversion-value"
  ]);
  const revised = patchSource(source,[patch],{
    parse,parseCss:() => ({children:[]}),generateCss:() => "",supports:() => true
  });
  assert.match(revised,/data-eid="layout-conversion-card"[^>]+background-color: #e8f1e9/);
  assert.match(revised,/data-eid="layout-conversion-value"[^>]+font-size: 33px[^>]+>8.6%</);
  assert.match(revised,/<article class="metric" data-eid="layout-retention-card" data-name="Retention card">/);
  const traffic = (html) => html.match(/<ol class="histogram"[\s\S]+?<\/ol>/)[0];
  assert.equal(traffic(revised),traffic(source));
});
