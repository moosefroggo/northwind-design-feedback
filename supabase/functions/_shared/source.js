import {insertionAllowed, insertionMarkup, isInsertion, validateInsertion} from "./insert.js";
import {heroImageMarkup, isHeroImage} from "./hero-image.js";
import {isMotion, motionSource, validateMotion} from "./motion.js";
import {validatePatch} from "./patch.js";

const attr = (node, name) => node.attrs?.find((item) => item.name === name)?.value;
const escapeHtml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function indexSource(source,parse) {
  const tree = parse(source, {sourceCodeLocationInfo:true});
  const targets = new Map();
  function visit(node) {
    const id = attr(node, "data-eid");
    if (id) {
      if (targets.has(id)) throw new Error("Duplicate editable ID: " + id);
      targets.set(id, {node, canReplaceText:node.childNodes.every((child) => child.nodeName === "#text")});
    }
    node.childNodes?.forEach(visit);
  }
  visit(tree);
  return targets;
}

export function patchSource(source, operations, {parse, parseCss, generateCss, supports}) {
  let targets = indexSource(source,parse);
  for (const batch of operations) {
    if (!Array.isArray(batch) || !batch.length) throw new Error("Invalid edit batch.");
    for (const raw of batch.filter(isInsertion)) {
      const {target,insert} = validateInsertion(raw);
      const anchor = targets.get(target)?.node;
      if (!anchor || targets.has(insert.id) || !insertionAllowed(anchor,insert,(node) => node.tagName,(node) => node.parentNode)) {
        throw new Error("The element cannot be inserted at that location.");
      }
      const location = anchor.sourceCodeLocation;
      const offsets = {before:location.startOffset,after:location.endOffset,"inside-start":location.startTag.endOffset,"inside-end":location.endTag?.startOffset};
      const offset = offsets[insert.position];
      if (offset === undefined) throw new Error("The insertion anchor has no matching source tag.");
      source = source.slice(0,offset) + insertionMarkup(insert) + source.slice(offset);
      targets = indexSource(source,parse);
    }
  }

  const combined = new Map();
  const motions = new Map();
  let image;
  for (const batch of operations) {
    if (!Array.isArray(batch) || !batch.length) throw new Error("Invalid edit batch.");
    const ordinary = [];
    for (const operation of batch) {
      if (isInsertion(operation)) continue;
      if (isMotion(operation)) {
        const {target,motion} = validateMotion(operation);
        if (!targets.has(target)) throw new Error("The animated element is absent from source.");
        motions.set(target,motion);
      } else if (isHeroImage(operation)) {
        const hero = targets.get("hero")?.node.sourceCodeLocation.endTag;
        if (!hero) throw new Error("The Northwind hero is missing from source.");
        image = [hero.startOffset,hero.startOffset,heroImageMarkup(operation)];
      } else {
        ordinary.push(operation);
      }
    }
    for (const patch of ordinary.length ? validatePatch(ordinary, targets, supports) : []) {
      const previous = combined.get(patch.target) || {};
      combined.set(patch.target, {...previous, ...patch, styles:{...previous.styles,...patch.styles}});
    }
  }
  const replacements = image ? [image] : [];
  for (const id of motions.keys()) {
    const tag = targets.get(id).node.sourceCodeLocation.startTag;
    replacements.push([tag.endOffset - 1,tag.endOffset - 1,' data-feedback-motion']);
  }
  for (const [id, patch] of combined) {
    const {node} = targets.get(id);
    const location = node.sourceCodeLocation;
    if (patch.text !== undefined) {
      if (!location.endTag) throw new Error("The element has no closing tag.");
      replacements.push([location.startTag.endOffset, location.endTag.startOffset, escapeHtml(patch.text)]);
    }
    if (Object.keys(patch.styles).length) {
      const oldStyle = attr(node, "style") || "";
      const properties = parseCss(oldStyle, {context:"declarationList"});
      properties.children = properties.children.filter((declaration) =>
        declaration.type !== "Declaration" || !Object.hasOwn(patch.styles, declaration.property.toLowerCase())
      );
      const style = [generateCss(properties), ...Object.entries(patch.styles).map(([key,value]) => key + ": " + value)]
        .filter(Boolean).join("; ") + ";";
      const replacement = 'style="' + escapeHtml(style) + '"';
      const existing = location.attrs?.style;
      if (existing) replacements.push([existing.startOffset, existing.endOffset, replacement]);
      else {
        const offset = location.startTag.endOffset - 1;
        replacements.push([offset, offset, " " + replacement]);
      }
    }
  }
  for (const [start,end,replacement] of replacements.sort((a,b) => b[0]-a[0])) {
    source = source.slice(0,start) + replacement + source.slice(end);
  }
  return motionSource(source,motions);
}
