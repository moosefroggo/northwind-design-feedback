import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {parse} from "parse5";
import {isStatsRowIntent, isStatsRowRequest, repairGuestStatsDrafts, statsColumns, statsRowPatch} from "../src/demo-stats.js";
import {patchSource} from "../supabase/functions/_shared/source.js";

const feedback = "Add one more row of stats.";
const chartStyle = {target:"layout-chart",styles:{"grid-template-columns":"1fr 1fr"}};

test("explicit row requests use a single structural command at either width", () => {
  assert.equal(isStatsRowRequest(feedback),true);
  assert.equal(isStatsRowRequest("Add another metrics row."),true);
  assert.equal(isStatsRowRequest("Add one more row of stats and rearrange the chart."),false);
  assert.equal(isStatsRowIntent("Add one more row of stats and rearrange the chart."),true);
  assert.equal(statsColumns("100px 100px"),2);
  assert.equal(statsColumns("repeat(3, minmax(0, 1fr))"),3);
  assert.equal(statsRowPatch("local",2).filter((op) => op.target === "layout-metrics").length,2);
});

test("the source gains complete cards and the chart is untouched", () => {
  const source = readFileSync(new URL("../public/layout.html",import.meta.url),"utf8");
  const inserted = statsRowPatch("source",3);
  const result = patchSource(source,[inserted],{
    parse,parseCss:() => ({children:[]}),generateCss:() => "",supports:() => true
  });
  assert.equal((result.match(/class="metric"/g) || []).length,6);
  assert.match(result,/New signups<span[^>]+style="[^"]+">2,149<\/span>/);
  const chart = (html) => html.match(/<ol class="histogram"[\s\S]+?<\/ol>/)[0];
  assert.equal(chart(result),chart(source));
});

test("repair replaces only a broken row request and respects preceding layout edits", () => {
  const explicitChart = {id:"explicit",feedback:"Make the chart two columns.",patch:[chartStyle]};
  const explicitGrid = {id:"grid",feedback:"Make the metrics grid two columns.",patch:[
    {target:"layout-metrics",styles:{"grid-template-columns":"repeat(2, minmax(0, 1fr))"}}
  ]};
  const broken = {id:"old",revision:3,feedback,route:"model",patch:[chartStyle]};
  const repaired = repairGuestStatsDrafts([explicitChart,explicitGrid,broken],3);
  assert.equal(repaired[0],explicitChart);
  assert.equal(repaired[1],explicitGrid);
  assert.equal(repaired[2].route,"rule");
  assert.equal(repaired[2].patch.filter((op) => op.target === "layout-metrics").length,2);
  assert.equal(repaired[2].patch.some((op) => op.target === "layout-chart"),false);
  assert.equal(repairGuestStatsDrafts(repaired,3)[2],repaired[2]);
});
