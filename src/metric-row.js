const redesignRequest = /^(?:please )?(?:redesign|restyle|refresh|revamp|rework) (?:(?:this|the) (?:entire |whole )?)?(?:(?:metrics?|stats?) )?row(?:\b(.*))$/i;

export function metricRowRequest(feedback) {
  const match = feedback.trim().match(redesignRequest);
  if (!match) return null;
  return {custom:match[1].replace(/[.!?]+$/,"").trim() !== ""};
}

export function selectedMetricRow(selection, grid) {
  if (!grid) return [];
  const cards = [...grid.children].filter((element) => element.matches(".metric[data-eid]"));
  const active = selection === grid ? cards[0] : selection.closest(".metric[data-eid]");
  if (!cards.includes(active)) return [];
  const anchor = active.getBoundingClientRect();
  return cards.filter((card) => {
    const rect = card.getBoundingClientRect();
    const overlap = Math.min(rect.bottom,anchor.bottom) - Math.max(rect.top,anchor.top);
    return card === active || overlap > Math.min(rect.height,anchor.height) * 0.5;
  });
}

export function metricRowRedesign(cards) {
  const includeValues = cards.length <= 4;
  return cards.flatMap((card) => {
    const patch = [{
      target:card.dataset.eid,
      styles:{
        "background-color":"#e8f1e9",
        color:"#193b2e",
        "border-radius":"12px",
        padding:"19px",
        "box-shadow":"inset 0 3px 0 #6b967a"
      }
    }];
    const value = includeValues && card.querySelector('strong[data-eid], [data-eid$="-value"]');
    if (value) patch.push({
      target:value.dataset.eid,
      styles:{color:"#173f2d","font-size":"33px","line-height":"1.08","letter-spacing":"-0.045em"}
    });
    return patch;
  });
}
