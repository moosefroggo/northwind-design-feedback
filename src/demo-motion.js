import {motionSource} from "../supabase/functions/_shared/motion.js";

const motionId = /^[a-z][\w-]{0,45}$/i;
const effects = new Set(["fade","words"]);

export function isDemoMotion(operation) {
  return !!operation && typeof operation.target === "string" && motionId.test(operation.target) && effects.has(operation.demoMotion);
}

export function builtInMotion(feedback, element) {
  if (element.childElementCount || !element.textContent.trim() || !motionId.test(element.dataset.eid)) return null;
  const command = feedback.trim();
  const fade = /^(?:please )?fade in (?:this|it|the (?:heading|headline|title|text))(?: on (?:page )?load)?[.!]?$/i;
  const words = /^(?:please )?animate (?:this|it|the (?:heading|headline|title|text)) word[- ]by[- ]word(?: on (?:page )?load)?(?:,? and replay it when I click it)?[.!]?$/i;
  const demoMotion = fade.test(command) ? "fade" : words.test(command) ? "words" : null;
  return demoMotion ? [{target:element.dataset.eid,demoMotion}] : null;
}

const fade = `target.animate([{opacity:0.15},{opacity:1}],{duration:620,easing:"ease-out"});`;
const words = `const words = [];
const label = target.textContent;
const pieces = label.split(/(\\s+)/);
target.replaceChildren();
for (const text of pieces) {
  if (!text || /^\\s+$/.test(text)) {
    target.appendChild(document.createTextNode(text));
    continue;
  }
  const word = document.createElement("span");
  word.textContent = text;
  word.style.display = "inline-block";
  word.setAttribute("aria-hidden","true");
  words.push(word);
  target.appendChild(word);
}
target.setAttribute("aria-label",label);
target.tabIndex = 0;
target.style.cursor = "pointer";
let active = [];
function play() {
  active.forEach((animation) => animation.cancel());
  active = words.map((word,index) => word.animate(
    [{opacity:0.2,transform:"translateY(9px)"},{opacity:1,transform:"translateY(0)"}],
    {duration:460,delay:index*85,easing:"ease-out",fill:"backwards"}
  ));
}
target.addEventListener("click",play);
target.addEventListener("keydown",(event) => {
  if (event.key === "Enter" || event.key === " ") { event.preventDefault(); play(); }
});
play();`;

export function renderDemoMotion(html, operations) {
  const motions = new Map();
  for (const operation of operations.filter(isDemoMotion)) {
    motions.set(operation.target,{css:"",script:operation.demoMotion === "fade" ? fade : words});
  }
  const csp = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; "
    + "font-src https://fonts.gstatic.com; img-src data: https://anyone-can-design.vercel.app https://northwind-design-feedback.vercel.app; "
    + "base-uri 'none'; form-action 'none'";
  return motionSource(html,motions).replace("<head>",`<head><meta http-equiv="Content-Security-Policy" content="${csp}">`);
}
