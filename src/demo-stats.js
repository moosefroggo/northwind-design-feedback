const metrics = [
  ["New signups","2,149"],
  ["Reports exported","681"],
  ["Active teams","138"],
  ["Average session","6m 24s"],
  ["Returning users","12,408"],
  ["Reports created","1,078"],
  ["Invites accepted","327"],
  ["Workspaces created","82"],
  ["Unique visitors","31,402"],
  ["Events captured","78,210"],
  ["Active projects","246"],
  ["Saved dashboards","529"]
];

export function isStatsRowRequest(feedback) {
  return /^(?:please )?(?:add|insert|append) (?:(?:one )?more |another |a new |an additional |a |one )?(?:row of (?:stats|statistics|metrics)|(?:stats|statistics|metrics|stat|metric) row)(?: (?:to|in|into) (?:the )?(?:dashboard|stats|metrics|(?:stat|stats|metric|metrics) grid))?[.!]?$/i.test(feedback.trim());
}

export function isStatsRowIntent(feedback) {
  return /\b(?:add|insert|append)\b.{0,45}\b(?:row of (?:stats|statistics|metrics)|(?:stats|statistics|metrics|stat|metric) row)\b/i.test(feedback);
}

export function statsColumns(template) {
  const repeat = template.match(/^repeat\(\s*([1-4])\s*,/i);
  if (repeat) return Number(repeat[1]);
  const tracks = template.trim().split(/\s+/);
  return tracks.every((track) => /^\d+(?:\.\d+)?px$/.test(track))
    ? Math.min(tracks.length,4) : 3;
}

export function statsRowPatch(editId, columns, offset = 0) {
  const key = String(editId).toLowerCase().replace(/[^\da-z]/g,"").slice(0,14) || "row";
  const patch = [];
  for (let index = 0; index < columns; index++) {
    const [label,value] = metrics[(offset + index) % metrics.length];
    const id = `insert-stat-${key}-${index+1}`;
    const valueId = id + "-value";
    patch.push(
      {target:"layout-metrics",insert:{id,tag:"div",position:"inside-end",text:label,className:"metric"}},
      {target:id,insert:{id:valueId,tag:"span",position:"inside-end",text:value}},
      {target:valueId,styles:{
        display:"block",color:"inherit","font-size":"29px","font-weight":"700",
        "line-height":"1.15","letter-spacing":"-0.035em",margin:"6px 0"
      }}
    );
  }
  return patch;
}

function metricInsertions(patch) {
  return patch.filter((operation) => operation.target === "layout-metrics" && operation.insert?.className === "metric");
}

export function repairGuestStatsDrafts(history, columns) {
  let created = 0;
  let gridColumns = columns;
  return history.map((edit) => {
    if (!isStatsRowRequest(edit.feedback)) {
      const latest = edit.patch.findLast((operation) =>
        operation.target === "layout-metrics" && typeof operation.styles?.["grid-template-columns"] === "string"
      );
      if (latest) gridColumns = statsColumns(latest.styles["grid-template-columns"]);
      return edit;
    }
    const additions = metricInsertions(edit.patch);
    const touchesUnrelatedElements = edit.patch.some((operation) =>
      typeof operation.target !== "string" || !/^(?:layout-metrics|insert-.+)$/.test(operation.target)
    );
    if (additions.length && !touchesUnrelatedElements) {
      created += additions.length;
      return edit;
    }
    const patch = statsRowPatch(edit.id || edit.revision,gridColumns,created);
    created += gridColumns;
    return {...edit,route:"rule",patch};
  });
}
