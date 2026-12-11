const tags = new Set(["button","a","p","h2","h3","span","div","section","ul","li","hr"]);
const namePattern = /^[a-z][a-z\d-]{0,46}$/;
const placement = new Set(["inside-start","inside-end","before","after"]);
const classPattern = /^(?:[a-z][\w-]*)(?: [a-z][\w-]*)*$/i;

export function isInsertion(operation) {
  return !!operation && Object.hasOwn(operation,"insert");
}

export function validateInsertion(operation) {
  const {target,insert} = operation || {};
  if (!namePattern.test(target) || !insert || !namePattern.test(insert.id) || !insert.id.startsWith("insert-")
      || !tags.has(insert.tag) || !placement.has(insert.position)
      || typeof insert.text !== "string" || insert.text.length > 250) {
    throw new Error("Specify a valid element, target, and placement.");
  }
  if (insert.className !== undefined && (typeof insert.className !== "string" || insert.className.length > 90 || !classPattern.test(insert.className))) {
    throw new Error("The inserted element uses an unsupported class name.");
  }
  if (insert.href !== undefined && (insert.tag !== "a" || typeof insert.href !== "string" || insert.href.length > 250
      || !/^(?:#[\w-]*|\/(?!\/)[\w/?.#=&%-]*|https:\/\/[\w][\w./?#=&%:-]*)$/i.test(insert.href))) {
    throw new Error("Specify a page link or an HTTPS URL.");
  }
  return {target,insert:{id:insert.id,tag:insert.tag,position:insert.position,text:insert.text,className:insert.className,href:insert.href}};
}

const escape = (value) => value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");

export function insertionMarkup(spec) {
  const {id,tag,text,className,href} = spec;
  const attrs = ` data-eid="${id}" data-name="${escape(text.trim().slice(0,80) || tag)}"`
    + (className ? ` class="${escape(className)}"` : "")
    + (tag === "a" ? ` href="${escape(href || "#")}"` : "")
    + (tag === "button" ? ' type="button"' : "");
  return tag === "hr" ? `<${tag}${attrs}>` : `<${tag}${attrs}>${escape(text)}</${tag}>`;
}

export function insertionAllowed(anchor, spec, tagOf, parentOf) {
  const inside = spec.position.startsWith("inside");
  const container = inside ? anchor : parentOf(anchor);
  const tag = container && tagOf(container);
  if (["main","section","article","div","header","footer","aside","nav","li","td","body"].includes(tag)) return spec.tag !== "li";
  if (tag === "ul" || tag === "ol") return spec.tag === "li";
  return false;
}
