import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {parse} from "parse5";
import {patchSource} from "../supabase/functions/_shared/source.js";

const source = readFileSync(new URL("../public/northwind.html",import.meta.url),"utf8");
const motion = {target:"headline",motion:{
  css:'[data-eid="headline"] { transform-origin: center; }',
  script:'const play = () => target.animate([{opacity:0},{opacity:1}], 450); play(); target.addEventListener("click", play);'
}};
const dependencies = {parse};

test("motion and text use the same source compiler", () => {
  const result = patchSource(source,[[{target:"headline",text:"New title"}],[motion]],dependencies);
  assert.match(result,/data-feedback-motion>New title<\/h1>/);
  assert.ok(result.includes(motion.motion.css));
  assert.ok(result.includes(motion.motion.script));
  assert.ok(result.includes('matchMedia("(prefers-reduced-motion: reduce)").matches'));
  assert.ok(result.indexOf("data-motion-for") < result.indexOf("</body>"));
});

test("a later draft replaces the earlier code for that element", () => {
  const edited = {...motion,motion:{css:"",script:"target.classList.add('ready');"}};
  const result = patchSource(source,[[motion],[edited]],dependencies);
  assert.match(result,/target\.classList\.add\('ready'\)/);
  assert.doesNotMatch(result,/const play/);
});

test("generated code cannot close its script element or edit missing elements", () => {
  assert.throws(() => patchSource(source,[[{...motion,target:"missing"}]],dependencies),/absent/);
  const unsafe = {...motion,motion:{css:"",script:'"</script><script>"'}};
  assert.throws(() => patchSource(source,[[unsafe]],dependencies),/supported CSS or JavaScript/);
});

test("adding the dashboard image writes one real image in the hero", () => {
  const image = {target:"hero",image:"northwind-dashboard"};
  const result = patchSource(source,[[image],[image]],dependencies);
  assert.equal(result.match(/data-feedback-hero-image/g)?.length,1);
  assert.match(result, /<img[^>]+northwind-dashboard\.jpg[^>]+><\/header>/);
  assert.match(result, /Understand your product, finally\.<\/h1>/);
});
