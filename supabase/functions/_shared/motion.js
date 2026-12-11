const idPattern = /^[a-z][\w-]{0,40}$/i;

export function validateMotion(operation) {
  if (!operation || !idPattern.test(operation.target) || !Object.hasOwn(operation, "motion")) {
    throw new Error("The motion edit must identify its element.");
  }
  const {css, script} = operation.motion || {};
  if (typeof css !== "string" || typeof script !== "string" || css.length > 4000 || script.length > 5500
      || (!css.trim() && !script.trim()) || /<\/?style|@import|url\s*\(/i.test(css)
      || /<\/?script/i.test(script)) {
    throw new Error("The motion edit exceeds the supported CSS or JavaScript format.");
  }
  return {target:operation.target,motion:{css,script}};
}

export function isMotion(operation) {
  return !!operation && Object.hasOwn(operation,"motion");
}

export function motionSource(source, motions) {
  if (!motions.size) return source;
  if (!/<\/body>/i.test(source)) throw new Error("The page needs a closing body tag for motion code.");
  let blocks = "";
  for (const [id, {css, script}] of motions) {
    blocks += `\n<!-- Design feedback motion: ${id} -->\n`;
    if (css.trim()) blocks += `<style data-motion-for="${id}">\n${css}\n</style>\n`;
    if (script.trim()) {
      const target = JSON.stringify('[data-eid="' + id + '"]');
      blocks += `<script data-motion-for="${id}">\n(() => {\n  "use strict";\n  const target = document.querySelector(${target});\n  if (!target) return;\n  target.setAttribute("data-feedback-motion", "");\n  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;\n${script}\n})();\n</script>\n`;
    }
  }
  return source.replace(/<\/body>/i, (closing) =>
    blocks + '<style data-feedback-reduced-motion>@media (prefers-reduced-motion: reduce) { [data-feedback-motion], [data-feedback-motion] * { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; } }</style>\n' + closing
  );
}
