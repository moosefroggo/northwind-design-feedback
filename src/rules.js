var SERIF_STACK = 'Georgia, "Times New Roman", Times, serif';
var SANS_STACK = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
var MONO_STACK = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
function parsePx(v) { var n = parseFloat(String(v || "")); return isNaN(n) ? 0 : n; }
function parseRgb(s) {
  var m = String(s || "").match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/);
  if (!m) return null;
  return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
}
function shade(rgb, mode) {
  function f(c) {
    return mode === "darken" ? Math.round(c * 0.62) : Math.round(c + (255 - c) * 0.42);
  }
  return "rgb(" + f(rgb.r) + ", " + f(rgb.g) + ", " + f(rgb.b) + ")";
}
function interpretLocal(feedback, targetEl) {
  if (!targetEl) return null;
  // Defense in depth: content (text) requests never reach the style
  // interpreter, even if a caller forgets to route them first.

  var s = " " + String(feedback || "").toLowerCase().replace(/\s+/g, " ") + " ";
  var cs = targetEl.ownerDocument.defaultView.getComputedStyle(targetEl);
  var css = {};
  var matched = [];
  function set(prop, val, label) { css[prop] = val; if (matched.indexOf(label) < 0) matched.push(label); }

  // Fonts — order matters: "sans-serif" contains "serif", mono wins ties.
  // A font rule fires ONLY on explicit font words (serif, sans,
  // monospace/mono, font, typeface), always as whole words — never on
  // substrings, so e.g. "em" in "em dash" or "demo" can never reach
  // a font rule.
  if (/\bmonospace\b|\bmonospaced\b|\bmono\b/.test(s)) set("font-family", MONO_STACK, "monospace font");
  else if (/\bsans-serif\b|\bsans serif\b|\bsans\b/.test(s)) set("font-family", SANS_STACK, "sans font");
  else if (/\bserif\b/.test(s)) set("font-family", SERIF_STACK, "serif font");
  if (/\bitalic(s|ised|ized)?\b/.test(s)) set("font-style", "italic", "italic");
  if (/\bbolder\b/.test(s)) set("font-weight", "800", "bolder");
  else if (/\bbold\b/.test(s)) set("font-weight", "700", "bold");
  if (/\bunderline(d)?\b/.test(s)) set("text-decoration", "underline", "underline");
  if (/\buppercase\b|\ball caps\b/.test(s)) set("text-transform", "uppercase", "uppercase");
  else if (/\blowercase\b/.test(s)) set("text-transform", "lowercase", "lowercase");
  else if (/\bcapitali[sz]e(d)?\b|\btitle case\b/.test(s)) set("text-transform", "capitalize", "capitalize");

  // Size — relative to the element's current computed size, so it
  // always produces a real change.
  var fs = parsePx(cs.fontSize) || 16;
  if (/\bmuch bigger\b|\bway bigger\b|\bhuge\b/.test(s)) set("font-size", Math.round(fs * 1.5) + "px", "much bigger");
  else if (/\bbigger\b|\blarger\b|\bbig\b/.test(s)) set("font-size", Math.round(fs * 1.25) + "px", "bigger");
  else if (/\bmu?ch smaller\b|\btiny\b/.test(s)) set("font-size", Math.round(fs * 0.65) + "px", "much smaller");
  else if (/\bsmaller\b|\blittle smaller\b/.test(s)) set("font-size", Math.round(fs * 0.8) + "px", "smaller");

  // Corners
  if (/\brounder\b|\bmore rounded\b|\brounder corners\b/.test(s)) {
    var br = parsePx(cs.borderRadius);
    set("border-radius", (br > 0 ? Math.round(br + 10) : 16) + "px", "rounder");
  } else if (/\bsquare(r)? corners\b|\bsharp corners\b/.test(s)) set("border-radius", "0px", "square corners");

  // Colour darkening / lightening — background for filled elements
  // (buttons, banners), text colour otherwise.
  var wantsBg = /\bbackground\b|\bbg\b/.test(s);
  var bg = parseRgb(cs.backgroundColor);
  var hasBg = bg && bg.a > 0;
  var kind = targetEl.getAttribute("data-kind") || "";
  var colourProp = (wantsBg || (hasBg && (kind === "button" || kind === "banner"))) ? "background-color" : "color";
  var base = parseRgb(colourProp === "background-color" ? cs.backgroundColor : cs.color);
  if (/\bdarker\b|\bdarken\b/.test(s) && base) set(colourProp, shade(base, "darken"), "darker");
  if (/\blighter\b|\blighten\b|\bbrighter\b/.test(s) && base) set(colourProp, shade(base, "lighten"), "lighter");

  // Alignment
  if (/\bcent(er|re)( it| this| text| aligned)?\b|\bcentered\b|\bcentred\b/.test(s)) set("text-align", "center", "center");
  else if (/\bleft(-| )?align(ed)?\b|\balign (it )?left\b/.test(s)) set("text-align", "left", "left align");
  else if (/\bright(-| )?align(ed)?\b|\balign (it )?right\b/.test(s)) set("text-align", "right", "right align");

  // Visibility
  if (/\bhide\b|\bhidden\b|\binvisible\b|\bremove it\b/.test(s)) set("display", "none", "hide");
  if (/\bshow\b|\bunhide\b|\bvisible\b|\bbring (it )?back\b/.test(s)) {
    var tag = targetEl.tagName.toLowerCase();
    var natural = (tag === "a" || tag === "span") ? "inline" : (tag === "button") ? "inline-block" : "block";
    css["display"] = natural; css["visibility"] = "visible"; css["opacity"] = "1";
    if (matched.indexOf("show") < 0) matched.push("show");
  }

  // Spacing — letter-spacing for text, gap for flex/grid containers.
  var moreSpace = /\bmore (spacing|space)\b|\bspread (it )?out\b|\bairier\b|\blooser\b/.test(s);
  var lessSpace = /\bless (spacing|space)\b|\btighter spacing\b|\bmore compact\b/.test(s);
  if (moreSpace || lessSpace) {
    var dir = moreSpace ? 1 : -1;
    if (cs.display === "flex" || cs.display === "grid" || cs.display === "inline-flex") {
      var g = parsePx(cs.gap);
      set("gap", Math.max(0, (isNaN(g) ? 0 : g) + dir * 10) + "px", dir > 0 ? "more spacing" : "less spacing");
    } else {
      var ls = cs.letterSpacing === "normal" ? 0 : parsePx(cs.letterSpacing);
      set("letter-spacing", ((ls + dir * 1.5) / 16).toFixed(3) + "em", dir > 0 ? "more spacing" : "less spacing");
      var pad = parsePx(cs.paddingTop);
      if (pad > 0) set("padding", Math.max(0, pad + dir * 6) + "px", dir > 0 ? "more spacing" : "less spacing");
    }
  }

  // Shadow
  if (/\bno shadow\b|\bremove (the )?shadow\b|\bflat\b/.test(s)) set("box-shadow", "none", "no shadow");
  else if (/\bshadow\b|\bdrop shadow\b|\belevated\b|\belevate\b/.test(s)) set("box-shadow", "0 12px 32px rgba(0,0,0,0.20)", "shadow");

  // Emphasis — "make the button stand out": heavier weight, more
  // padding, a real shadow. Values are relative to the element's
  // current ones, so the change is always measurable.
  if (/\bstand out\b|\bstandout\b|\bpop\b|\bemphasi[sz]e\b|\bmore prominent\b/.test(s)) {
    set("font-weight", "800", "stand out");
    set("box-shadow", "0 10px 28px rgba(0,0,0,0.22)", "stand out");
    var padT = parsePx(cs.paddingTop), padL = parsePx(cs.paddingLeft);
    if (padT > 0) set("padding", Math.round(padT * 1.35) + "px " + Math.round((padL || padT) * 1.3) + "px", "stand out");
  }

  if (!Object.keys(css).length) return null;
  return { css: css, text: null, summary: "Local: " + matched.join(", "), rawKeys: Object.keys(css), localRules: matched };
}

const valueRequest = /^(?:change|set|update) (?:the )?value to (.+)$/i;

export function statValueTarget(command, element) {
  if (!valueRequest.test(command)) return null;
  if (element.dataset.kind === "stat-value") return element;
  return element.dataset.kind === "stat" ? element.querySelector(':scope > [data-kind="stat-value"]') : null;
}

function statValuePatch(command, element) {
  const field = statValueTarget(command, element);
  if (!field) return null;
  const candidate = command.match(valueRequest)[1].trim();
  const quoted = candidate.match(/^["“]([^"”]{1,80})["”][.!]?$/);
  const numeric = candidate.match(/^([+-]?\d[\d,]*(?:\.\d+)?(?:[%+]|\s(?:s|min|h|hours?|days?|seconds?|minutes?))?)[.!]?$/i);
  const value = quoted?.[1] ?? numeric?.[1];
  return value === undefined ? null : [{target:field.dataset.eid,text:value}];
}

const numericSpacing = /^(?:please )?(?:set|change|make) (?:the )?((?:(?:top|right|bottom|left) )?(?:padding|margin)|(?:column |row )?gap) to (-?\d+(?:\.\d+)?)(px|rem|em|%)?[.!]?$/i;
const columnCount = {one:1,two:2,three:3,four:4};

function exactStyle(command, element) {
  const spacing = command.match(numericSpacing);
  if (spacing) {
    const [,name,number,unit] = spacing;
    const words = name.toLowerCase().split(" ");
    if (!words.includes("margin") && Number(number) < 0) return null;
    const property = words.length > 1 && words[1] !== "gap" ? words.reverse().join("-") : words.join("-");
    return {[property]:number + (unit?.toLowerCase() || "px")};
  }

  const grid = command.match(/^(?:please )?(?:make (?:this|it|the grid)|set (?:this|the) grid to) (?:a )?([1-4]|one|two|three|four)(?:-| )column(?:s| grid)?[.!]?$/i);
  if (grid && element.childElementCount > 1) {
    const columns = columnCount[grid[1].toLowerCase()] || Number(grid[1]);
    return {display:"grid","grid-template-columns":`repeat(${columns}, minmax(0, 1fr))`};
  }

  const color = command.match(/^(?:please )?(?:set|change) (?:the )?(text color|background color|color) to (#[\da-f]{3,8}|[a-z]{3,24})[.!]?$/i);
  if (color && element.ownerDocument?.defaultView.CSS.supports("color",color[2])) {
    return {[color[1].toLowerCase() === "background color" ? "background-color" : "color"]:color[2]};
  }
  return null;
}

// The local route accepts one complete instruction. Other feedback goes through the planner.
export function localPatch(feedback, element) {
  const command = feedback.trim();
  const statValue = statValuePatch(command, element);
  if (statValue) return statValue;
  const exact = exactStyle(command,element);
  if (exact) return [{target:element.dataset.eid,styles:exact}];
  const text = command.match(/^(?:change (?:the )?(?:text|copy|label|headline) to|rename (?:it )?to) ["“]([^"”]+)["”][.!]?$/i);
  if (text && element.childElementCount === 0) return [{target:element.dataset.eid, text:text[1]}];
  const singleStyle = /^(?:(?:make (?:it|this|the (?:text|button|headline|section))|use|set it to) )?(?:(?:much |way )?bigger|larger|big|huge|(?:much |a little )?smaller|tiny|bolder|bold|italic|underline|uppercase|all caps|lowercase|title case|(?:a )?(?:sans[- ]serif|serif|monospace)(?: font)?|rounder(?: corners)?|more rounded|square corners|sharp corners|(?:background )?(?:darker|lighter|brighter)|center(?: it| text)?|centered|left align|right align|more spacing|less spacing|tighter spacing|more compact|add a shadow|no shadow|remove (?:the )?shadow|stand out)[.!]?$/i;
  if (!singleStyle.test(command)) return null;
  const result = interpretLocal(command, element);
  if (!result) return null;
  return [{target:element.dataset.eid, styles:result.css}];
}
