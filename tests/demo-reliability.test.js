import assert from "node:assert/strict";
import test from "node:test";
import {Script} from "node:vm";
import {builtInMotion, renderDemoMotion} from "../src/demo-motion.js";
import {localPatch} from "../src/rules.js";

const traffic = {dataset:{eid:"layout-traffic"},childElementCount:2};
const heading = {dataset:{eid:"layout-title"},childElementCount:0,textContent:"Product overview"};

test("specific spacing and grid commands resolve without the hosted model", () => {
  assert.deepEqual(localPatch("Set the padding to 28px.",traffic),[{target:"layout-traffic",styles:{padding:"28px"}}]);
  assert.deepEqual(localPatch("Change the bottom margin to -6px.",traffic),[{target:"layout-traffic",styles:{"margin-bottom":"-6px"}}]);
  assert.deepEqual(localPatch("Make this a two-column grid.",traffic),[{
    target:"layout-traffic",styles:{display:"grid","grid-template-columns":"repeat(2, minmax(0, 1fr))"}
  }]);
  assert.equal(localPatch("Set the gap to -12px.",traffic),null);
  assert.equal(localPatch("Set the padding to 28px and move the heading.",traffic),null);
});

test("known motion uses isolated, executable code and respects reduced motion", () => {
  const patch = builtInMotion("Animate the title word by word on load, and replay it when I click it.",heading);
  assert.deepEqual(patch,[{target:"layout-title",demoMotion:"words"}]);
  const html = renderDemoMotion('<!doctype html><html><head></head><body><h1 data-eid="layout-title">Product overview</h1></body></html>',patch);
  assert.match(html,/default-src 'none'/);
  assert.match(html,/prefers-reduced-motion/);
  assert.match(html,/addEventListener\("click",play\)/);
  const script = html.match(/<script[^>]*>([\s\S]*?)<\/script>/);
  assert.ok(script);
  assert.doesNotThrow(() => new Script(script[1]));
  assert.equal(builtInMotion("Animate the title when it scrolls out of view.",heading),null);
});
