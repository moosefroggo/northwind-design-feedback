export const properties = [
  "color", "background-color", "font-size", "font-weight", "font-family",
  "font-style", "line-height", "letter-spacing", "text-align", "text-transform",
  "text-decoration", "padding", "margin", "gap", "border-radius",
  "box-shadow", "display", "visibility", "opacity", "max-width", "min-width", "width",
  "padding-top", "padding-right", "padding-bottom", "padding-left", "padding-inline", "padding-block",
  "margin-top", "margin-right", "margin-bottom", "margin-left", "margin-inline", "margin-block",
  "row-gap", "column-gap", "grid-template-columns", "grid-template-rows", "grid-column", "grid-row",
  "flex", "flex-direction", "flex-wrap", "justify-content", "align-items", "align-self", "order"
];
const allowed = new Set(properties);

/** @param {(property: string, value: string) => boolean} supports */
export function validatePatch(value, targets, supports = () => true) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 8) throw new Error("Expected 1–8 changes.");
  return value.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) || !targets.has(entry.target)) throw new Error("Unknown element.");
    const patch = {target: entry.target};
    if (entry.text !== undefined) {
      if (!targets.get(entry.target).canReplaceText || typeof entry.text !== "string" || entry.text.length > 400) {
        throw new Error("Text can only replace a text-only element and must have at most 400 characters.");
      }
      patch.text = entry.text;
    }
    if (entry.styles !== undefined) {
      if (!entry.styles || typeof entry.styles !== "object" || Array.isArray(entry.styles)) throw new Error("Expected CSS properties.");
      const declarations = Object.entries(entry.styles);
      if (declarations.length > 10) throw new Error("Too many CSS declarations.");
      patch.styles = {};
      for (const [property, value] of declarations) {
        if (!allowed.has(property) || typeof value !== "string" || !value.trim() || value.length > 180
            || /[;{}<>!\\@\u0000-\u001f]|\/\*|url\s*\(|var\s*\(/i.test(value) || !supports(property, value)) {
          throw new Error(`Unsupported CSS for ${property}.`);
        }
        patch.styles[property] = value;
      }
    }
    if (patch.text === undefined && !Object.keys(patch.styles || {}).length) throw new Error("No applicable change.");
    return patch;
  });
}
