import {insertionAllowed, insertionMarkup, isInsertion, validateInsertion} from "../supabase/functions/_shared/insert.js";
import {heroImageAttributes, heroImageMarkup, isHeroImage} from "../supabase/functions/_shared/hero-image.js";
import {createClient} from "@supabase/supabase-js";
import {validatePatch} from "../supabase/functions/_shared/patch.js";
import {isMotion} from "../supabase/functions/_shared/motion.js";
import {metricRowRedesign, metricRowRequest, selectedMetricRow} from "./metric-row.js";
import {isStatsRowIntent, isStatsRowRequest, repairGuestStatsDrafts, statsColumns, statsRowPatch} from "./demo-stats.js";
import {builtInMotion, isDemoMotion, renderDemoMotion} from "./demo-motion.js";
import {localPatch, statValueTarget} from "./rules.js";
import "./styles.css";

const $ = (id) => document.getElementById(id);
const frame = $("preview"), prompt = $("prompt");
const configuration = globalThis.NORTHWIND_CONFIG || {};
const url = import.meta.env.VITE_SUPABASE_URL || configuration.supabaseUrl;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || configuration.supabaseKey;
const repo = import.meta.env.VITE_GITHUB_REPO || configuration.repository;
const cloud = url && key ? createClient(url, key) : null;
const targets = new Map();
const originals = new Map();
const pageParams = new URL(location.href).searchParams;
const layoutView = pageParams.get("view") === "layout";
const guestMode = pageParams.get("demo") === "1" || !pageParams.has("session");
const guestStorage = "northwind-public-v1-" + (layoutView ? "layout" : "hero");
if (!guestMode) document.title = "Northwind / Feedback";
const defaultTarget = layoutView ? "layout-title" : "headline";
let selected, hovered, user, session, channel, requestedSession, motionPreview;
let edits = [], busy = false, loading = !!cloud && !guestMode, syncVersion = 0;

const composer = $("feedback");
const changelog = $("changelog");
let pointer, anchor, statusTimer, positionFrame;

function status(text, error = false, outside = false) {
  const notice = composer.hidden || outside ? $("status") : $("feedback-status");
  clearTimeout(statusTimer);
  $("status").textContent = "";
  $("feedback-status").textContent = "";
  $("feedback-sign-in").hidden = true;
  notice.textContent = text;
  notice.classList.toggle("error", error);
  if (notice === $("status")) statusTimer = setTimeout(() => { notice.textContent = ""; }, 3500);
  else positionComposer();
}

function select(element) {
  if (!element) return;
  selected?.removeAttribute("data-feedback-selected");
  selected = element;
  if (!composer.hidden) element.setAttribute("data-feedback-selected", "");
  $("target").textContent = element.dataset.name || element.dataset.eid;
  $("apply").disabled = loading || busy;
}

function positionComposer() {
  if (composer.hidden || !anchor) return;
  const margin = 10, offset = 13;
  const maxX = window.innerWidth - composer.offsetWidth - margin;
  const maxY = window.innerHeight - composer.offsetHeight - margin;
  const x = anchor.x + offset > maxX ? anchor.x - composer.offsetWidth - offset : anchor.x + offset;
  const y = anchor.y + offset > maxY ? anchor.y - composer.offsetHeight - offset : anchor.y + offset;
  composer.style.left = Math.max(margin, Math.min(maxX, x)) + "px";
  composer.style.top = Math.max(margin, Math.min(maxY, y)) + "px";
}

function trackPointer(event) {
  if (event.pointerType === "touch") return;
  pointer = {x:event.clientX, y:event.clientY};
  if (composer.hidden) return;
  anchor = pointer;
  if (positionFrame) return;
  positionFrame = requestAnimationFrame(() => {
    positionFrame = null;
    positionComposer();
  });
}

function toggleLog(open, focus = false) {
  changelog.hidden = !open;
  $("log-toggle").setAttribute("aria-expanded", String(open));
  if (focus) $(open ? "close-log" : "log-toggle").focus();
}

function openComposer(element, point) {
  if (!element || busy) return;
  if (element !== selected) prompt.value = "";
  toggleLog(false);
  composer.hidden = false;
  select(element);
  const rect = element.getBoundingClientRect();
  anchor = point || {x:rect.left + Math.min(rect.width / 2, 120),y:rect.top + Math.min(rect.height / 2, 40)};
  status("");
  positionComposer();
  prompt.focus({preventScroll:true});
}

function closeComposer() {
  composer.hidden = true;
  selected?.removeAttribute("data-feedback-selected");
  $("feedback-status").textContent = "";
}

function shortcut(event) {
  if (event.key === "Escape") {
    if (!$("motion-stage").hidden) { closeMotion(); return; }
    if (!composer.hidden && !busy) { closeComposer(); frame.focus(); }
    else if (!changelog.hidden) toggleLog(false,true);
    return;
  }
  if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || /^(INPUT|TEXTAREA)$/.test(event.target.tagName)) return;
  event.preventDefault();
  openComposer(hovered || selected || targets.get(defaultTarget)?.element, pointer);
}
document.addEventListener("keydown", shortcut);
$("feedback-guide").addEventListener("click",() => openComposer(selected || targets.get(defaultTarget)?.element));
document.addEventListener("pointermove", (event) => {
  if (!composer.contains(event.target) && !changelog.contains(event.target)) trackPointer(event);
});
document.addEventListener("pointerdown", (event) => {
  if (!composer.hidden && !composer.contains(event.target) && !busy) closeComposer();
  if (!changelog.hidden && !changelog.contains(event.target) && !$("log-toggle").contains(event.target)) toggleLog(false);
});
window.addEventListener("resize",positionComposer);
$("log-toggle").addEventListener("click",() => toggleLog(changelog.hidden,true));
$("close-log").addEventListener("click",() => toggleLog(false,true));

frame.addEventListener("load", () => {
  const page = frame.contentDocument;
  const style = page.createElement("style");
  style.textContent = "[data-eid]{cursor:crosshair}[data-eid]:hover{outline:1px dashed #d64300;outline-offset:3px}[data-feedback-selected]{outline:2px solid #d64300;outline-offset:4px}";
  style.id = "feedback-selection-styles";
  page.head.append(style);
  targets.clear();
  originals.clear();
  for (const element of page.querySelectorAll("main[data-eid], main [data-eid]")) registerTarget(element);
  page.addEventListener("pointermove", (event) => {
    trackPointer(event);
    hovered = event.target.closest("[data-eid]");
  });
  page.addEventListener("pointerleave", () => { hovered = null; pointer = null; });
  page.addEventListener("keydown", shortcut);
  page.addEventListener("click", (event) => {
    const target = event.target.closest("[data-eid]");
    if (target || event.target.closest("a")) event.preventDefault();
    if (target) openComposer(target,event.detail ? {x:event.clientX,y:event.clientY} : null);
    else if (!busy) { closeComposer(); toggleLog(false); }
  });
  if (guestMode && layoutView && targets.has("layout-metrics")) {
    const columns = currentMetricsColumns();
    const repaired = repairGuestStatsDrafts(edits,columns);
    if (repaired.some((edit,index) => edit !== edits[index])) {
      edits = repaired;
      try { localStorage.setItem(guestStorage,JSON.stringify(edits)); } catch {}
    }
  }
  select(targets.get(defaultTarget)?.element);
  $("feedback-guide").disabled = !selected;
  render();
}, {once:true});
frame.src = new URL(layoutView ? "layout.html" : "northwind.html", window.location.href).href;

function verify(patch) { return validatePatch(patch, targets, (property,value) => CSS.supports(property,value)); }

function registerTarget(element) {
  targets.set(element.dataset.eid,{
    element,
    get canReplaceText() { return element.childElementCount === 0; }
  });
  originals.set(element.dataset.eid,{style:element.getAttribute("style"),text:element.textContent});
}

function verifyDesignPatch(patch,feedback = "",selection = null) {
  const explicitPlacement = feedback.match(/\b(before|after) (?:this|the selected) (?:element|button|link|heading)\b/i);
  if (!Array.isArray(patch) || !patch.length || patch.length > 8) throw new Error("The edit was empty.");
  return patch.map((operation) => {
    if (!isInsertion(operation)) return verify([operation])[0];
    const checked = validateInsertion(explicitPlacement && selection ? {
      ...operation,target:selection.dataset.eid,insert:{...operation.insert,position:explicitPlacement[1].toLowerCase()}
    } : operation);
    const anchor = targets.get(checked.target)?.element;
    if (!anchor || !insertionAllowed(anchor,checked.insert,(node) => node.localName,(node) => node.parentElement)) {
      throw new Error("That location can’t contain the new element.");
    }
    return checked;
  });
}

function apply(patch) {
  const insertions = patch.filter(isInsertion);
  const stylesAndText = patch.filter((operation) => !isInsertion(operation) && !isHeroImage(operation));
  for (const operation of insertions) {
    const checked = verifyDesignPatch([operation])[0];
    const {target,insert} = checked;
    if (targets.get(insert.id)?.element.isConnected) continue;
    const anchor = targets.get(target).element;
    const locations = {"inside-start":"afterbegin","inside-end":"beforeend",before:"beforebegin",after:"afterend"};
    anchor.insertAdjacentHTML(locations[insert.position],insertionMarkup(insert));
    registerTarget(frame.contentDocument.querySelector(`[data-eid="${insert.id}"]`));
  }
  for (const operation of patch.filter(isHeroImage)) {
    heroImageMarkup(operation);
    const {element} = targets.get(operation.target);
    if (element.querySelector("[data-feedback-hero-image]")) continue;
    const image = element.ownerDocument.createElement("img");
    for (const [name,value] of Object.entries(heroImageAttributes)) image.setAttribute(name,value);
    image.src = new URL("northwind-dashboard.jpg",location.href).href;
    element.append(image);
  }
  for (const operation of stylesAndText.length ? verify(stylesAndText) : []) {
    const {element} = targets.get(operation.target);
    if (operation.text !== undefined) element.textContent = operation.text;
    for (const [property,value] of Object.entries(operation.styles || {})) element.style.setProperty(property,value);
  }
}

function render() {
  const retainedInsertions = new Set(edits.flatMap((edit) => edit.patch.filter(isInsertion).map((operation) => operation.insert.id)));
  for (const [id,{element}] of targets) {
    if (id.startsWith("insert-") && !retainedInsertions.has(id)) {
      element.remove();
      targets.delete(id);
      originals.delete(id);
    }
  }
  targets.get("hero")?.element.querySelector("[data-feedback-hero-image]")?.remove();
  for (const [id,{element,canReplaceText}] of targets) {
    const original = originals.get(id);
    if (canReplaceText && element.textContent !== original.text) element.textContent = original.text;
    if (original.style === null) element.removeAttribute("style");
    else element.setAttribute("style",original.style);
  }
  if (targets.size > 0) for (const edit of edits) {
    try {
      const stylesAndText = edit.patch.filter((operation) => !isMotion(operation) && !isDemoMotion(operation));
      if (stylesAndText.length) apply(stylesAndText);
    } catch { /* Invalid historical rows cannot change the preview. */ }
  }
  const list = $("history");
  list.replaceChildren();
  for (const edit of edits.slice(-15).toReversed()) {
    const item = document.createElement("li");
    const meta = document.createElement("small");
    meta.textContent = (edit.route === "rule" ? "Built-in rule" : "Hosted model") + " · " +
      (edit.revision <= (session?.saved_revision || 0) ? "Saved to code" : "Preview");
    item.append(document.createTextNode(edit.feedback),meta);
    list.append(item);
  }
  $("empty").hidden = edits.length > 0;
  $("change-count").hidden = edits.length === 0;
  $("change-count").textContent = String(edits.length);
  $("log-toggle").setAttribute("aria-label", edits.length ? `Changelog, ${edits.length} edits` : "Changelog");
  $("source").hidden = edits.length === 0;
  $("diff").textContent = edits.slice(-8).map((edit) =>
    edit.patch.map((op) => [`[data-eid="${op.target}"]`,
      ...Object.entries(op.styles || {}).map(([k,v]) => `  ${k}: ${v};`),
      ...(op.text === undefined ? [] : ["  text = " + JSON.stringify(op.text)]),
      ...(isMotion(op) ? [op.motion.css,op.motion.script] : []),
      ...(isDemoMotion(op) ? [`  Animation: ${op.demoMotion === "words" ? "word by word" : "fade in"}`] : []),
      ...(isHeroImage(op) ? [heroImageMarkup(op)] : []),
      ...(isInsertion(op) ? [`${op.insert.position} ${op.target}: ` + insertionMarkup(validateInsertion(op).insert)] : [])
    ].join("\n")).join("\n")
  ).join("\n\n");
  const canSave = !!(session && user && !user.is_anonymous && user.id === session.owner_id);
  $("preview-motion").hidden = !(canSave || guestMode) || !edits.some((edit) => edit.patch.some((op) => isMotion(op) || isDemoMotion(op)));
  $("preview-motion").disabled = busy;
  $("reset-demo").hidden = !guestMode || !edits.length;
  $("reset-demo").disabled = busy;
  for (const button of $("example-buttons").children) button.disabled = busy || !targets.has(button.dataset.target);
  $("save").hidden = guestMode;
  $("save").disabled = busy || loading || !canSave || edits.length <= session?.saved_revision;
  $("apply").disabled = loading || busy || !selected;
  const commit = $("commit");
  commit.hidden = !session?.saved_commit || !repo;
  if (!commit.hidden) commit.href = `https://github.com/${repo}/commit/${session.saved_commit}`;
}

async function refresh() {
  if (!requestedSession) return;
  const id = requestedSession;
  const sequence = ++syncVersion;
  const [info, history] = await Promise.all([
    cloud.from("feedback_sessions").select("*").eq("id",id).single(),
    cloud.from("feedback_edits").select("*").eq("session_id",id).order("revision")
  ]);
  if (info.error || history.error) throw new Error("Could not sync edits.");
  if (sequence !== syncVersion || id !== requestedSession) return;
  // An append may land between the two reads. The edit list is authoritative for replay.
  session = info.data;
  edits = history.data;
  render();
}

async function openSession() {
  const link = new URL(window.location.href);
  const id = link.searchParams.get("session");
  const {data,error} = await cloud.rpc("open_feedback_session",{link_id:id});
  if (error || !data) throw new Error("The session link could not be opened.");
  requestedSession = data;
  link.searchParams.set("session",data);
  history.replaceState(null,"",link);
  if (channel) await cloud.removeChannel(channel);
  const sync = () => refresh().catch((error) => status(error.message,true));
  channel = cloud.channel("feedback:" + data)
    .on("postgres_changes",{event:"INSERT",schema:"public",table:"feedback_edits",filter:"session_id=eq." + data},sync)
    .on("postgres_changes",{event:"UPDATE",schema:"public",table:"feedback_sessions",filter:"id=eq." + data},sync)
    .subscribe((state) => {
      if (state === "SUBSCRIBED") { $("connection").textContent = "Live session"; sync(); }
      if (state === "CHANNEL_ERROR" || state === "TIMED_OUT" || state === "CLOSED") $("connection").textContent = "Sync reconnecting…";
    });
  await refresh();
  $("share").hidden = false;
  $("account").hidden = !user.is_anonymous;
}

async function invoke(name, body) {
  const {data,error} = await cloud.functions.invoke(guestMode && name === "generate-patch" ? "guest-edit" : name,{
    body:guestMode ? {...body,guest:true} : body,
    signal:name === "generate-patch" ? AbortSignal.timeout(28_000) : undefined
  });
  if (!error) return data;
  const details = await error.context?.json?.().catch(() => null);
  throw new Error(details?.error || "The hosted service could not complete the request.");
}

const motionRequest = /^(?:please )?(?:animate\b|(?:add|apply|create|make) (?:.{0,60} )?(?:animation|motion|fade|slide|stagger)\b|(?:fade|slide|stagger|replay)\b)|\b(?:scroll-triggered|word by word|word-by-word|on (?:page )?load|on (?:hover|click|scroll))\b/i;

function currentMetricsColumns() {
  const grid = targets.get("layout-metrics").element;
  return statsColumns(grid.ownerDocument.defaultView.getComputedStyle(grid).gridTemplateColumns);
}

function guestPreviewBatches() {
  const batches = [];
  for (const edit of edits) {
    const operations = edit.patch.filter((operation) => !isDemoMotion(operation));
    for (let index = 0; index < operations.length; index += 8) batches.push(operations.slice(index,index+8));
  }
  return batches;
}

async function requestMotion(action, revision, details = {}) {
  const {data:{session:authSession}} = guestMode ? {data:{session:null}} : await cloud.auth.getSession();
  if (!guestMode && !authSession) throw new Error("Sign in to edit source.");
  const endpoint = import.meta.env.DEV ? "https://northwind-design-feedback.vercel.app/api/motion-preview" : "/api/motion-preview";
  const response = await fetch(endpoint,{
    method:"POST",signal:AbortSignal.timeout(65_000),
    headers:{...(authSession ? {authorization:"Bearer " + authSession.access_token} : {}),"content-type":"application/json"},
    body:JSON.stringify(guestMode ? {action,guest:true,view:layoutView ? "layout" : "hero",guestPatches:guestPreviewBatches(),...details}
      : {action,sessionId:session.id,revision,...details})
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "The motion preview is temporarily unavailable.");
  if (new URL(data.previewUrl).protocol !== "https:") throw new Error("The preview URL is invalid.");
  return data;
}

function demoMotionDocument() {
  const page = frame.contentDocument.documentElement.cloneNode(true);
  page.querySelector("#feedback-selection-styles")?.remove();
  page.querySelectorAll("[data-feedback-selected]").forEach((element) => element.removeAttribute("data-feedback-selected"));
  return renderDemoMotion("<!doctype html>" + page.outerHTML,edits.flatMap((edit) => edit.patch));
}

function loadMotion() {
  const preview = $("motion-frame");
  preview.removeAttribute("srcdoc");
  preview.removeAttribute("src");
  if (motionPreview.html) preview.srcdoc = motionPreview.html;
  else preview.src = motionPreview.url;
}

function openMotion(preview) {
  motionPreview = preview;
  closeComposer();
  toggleLog(false);
  $("motion-stage").hidden = false;
  loadMotion();
  $("close-motion").focus();
}

function closeMotion() {
  $("motion-stage").hidden = true;
  $("motion-frame").removeAttribute("srcdoc");
  $("motion-frame").removeAttribute("src");
  frame.focus();
}

$("close-motion").addEventListener("click",closeMotion);
$("restart-motion").addEventListener("click",loadMotion);

$("preview-motion").addEventListener("click",async () => {
  if ((!session && !guestMode) || busy) return;
  busy = true;
  status("Preparing motion preview…");
  render();
  try {
    const latest = edits.flatMap((edit) => edit.patch).findLast((operation) => isMotion(operation) || isDemoMotion(operation));
    if (isDemoMotion(latest)) openMotion({html:demoMotionDocument()});
    else {
      const {previewUrl} = await requestMotion("replay",edits.at(-1)?.revision || 0);
      openMotion({url:previewUrl});
    }
    status("");
  } catch (error) { status(error.message,true); }
  finally { busy = false; render(); }
});

$("feedback").addEventListener("submit", async (event) => {
  event.preventDefault();
  const feedback = prompt.value.trim(), target = selected;
  if (!target || !target.isConnected || !feedback || busy || loading) return;
  const base = edits.at(-1)?.revision || 0;
  const id = crypto.randomUUID(), started = performance.now();
  busy = true;
  render();
  try {
    const heroImageRequest = /^(?:please )?(?:add|insert|place) (?:an? |the )?(?:image|photo|picture|dashboard screenshot) (?:in|into|to|inside) (?:the )?hero(?: (?:area|section))?[.!]?$/i.test(feedback);
    if (heroImageRequest && targets.get("hero")?.element.querySelector("[data-feedback-hero-image]")) {
      status("The hero already has the Northwind dashboard image.");
      return;
    }
    const buttonRequest = feedback.match(/^(?:please )?(?:add|insert) (?:another|a|one more) button(?: (?:called|named|labeled) ["“]([^"”]{1,70})["”])?[.!]?$/i);
    const nearbyButton = buttonRequest && (target.localName === "button" ? target : [...target.querySelectorAll("button[data-eid]")].at(-1));
    if (buttonRequest?.[1] && nearbyButton && [...nearbyButton.parentElement.querySelectorAll("button")]
        .some((button) => button.textContent.trim().toLowerCase() === buttonRequest[1].trim().toLowerCase())) {
      status("That button is already in this group.");
      return;
    }
    const buttonPatch = nearbyButton && [{
      target:nearbyButton.dataset.eid,
      insert:{id:"insert-" + crypto.randomUUID().slice(0,12),tag:"button",position:"after",text:buttonRequest[1] || "Learn more",className:nearbyButton.className || undefined}
    }];
    const metricsGrid = targets.get("layout-metrics")?.element;
    const rowRequest = metricRowRequest(feedback);
    const metricRow = rowRequest ? selectedMetricRow(target,metricsGrid) : [];
    const redesignPatch = metricRow.length && !rowRequest.custom ? metricRowRedesign(metricRow) : null;
    const statsPatch = metricsGrid && isStatsRowRequest(feedback) ? statsRowPatch(
      id,currentMetricsColumns(),
      metricsGrid.querySelectorAll(':scope > [data-eid^="insert-stat-"]').length
    ) : null;
    const builtInPreview = guestMode ? builtInMotion(feedback,target) : null;
    let patch = heroImageRequest && targets.has("hero") ? [{target:"hero",image:"northwind-dashboard"}]
      : statsPatch || redesignPatch || buttonPatch || builtInPreview || localPatch(feedback,target);
    let route = "rule";
    let previewUrl;
    if (patch && !builtInPreview) {
      try {
        const before = [target.textContent,target.style.cssText];
        apply(patch);
        if (!heroImageRequest && !buttonPatch && !statsPatch && patch.every((operation) => operation.target === target.dataset.eid)
            && before[0] === target.textContent && before[1] === target.style.cssText) {
          status("That change is already applied.");
          return;
        }
      } catch (error) {
        if (statsPatch) throw new Error("Couldn’t add the row to the metrics grid.");
        if (redesignPatch) throw new Error("Couldn’t restyle those metric cards.");
        patch = null;
      }
    }
    if (!patch) {
      if (!cloud) throw new Error("Hosted model setup is pending. Try “make it bigger” or “rounder corners” for now.");
      if (!session && !guestMode) {
        if (user) throw new Error("Couldn’t reach the shared session. Reload and try again.");
        status("Sign in to use the hosted model.",true);
        $("feedback-sign-in").hidden = false;
        positionComposer();
        return;
      }
      route = "model";
      if (motionRequest.test(feedback)) {
        status("Writing motion code and preparing the preview…");
        const draft = await requestMotion("generate",base,{feedback,target:target.dataset.eid});
        patch = draft.patch;
        if (!patch?.length || !patch.every(isMotion)) throw new Error("The motion draft was invalid.");
        previewUrl = draft.previewUrl;
      } else {
        status("Generating an edit…");
        const modelTarget = statValueTarget(feedback, target) || target;
        const scoped = new Set([modelTarget.dataset.eid]);
        for (let parent=modelTarget.parentElement?.closest("[data-eid]");parent;parent=parent.parentElement?.closest("[data-eid]")) {
          scoped.add(parent.dataset.eid);
        }
        const rowTargets = metricRow.length ? metricRow.flatMap((card) =>
          [card,...card.querySelectorAll("[data-eid]")].map((element) => element.dataset.eid)
        ) : null;
        const candidateTargets = rowTargets || [...new Set([...scoped,...targets.keys()])];
        const elements = candidateTargets.slice(0,32).map((id) => {
          const {element,canReplaceText} = targets.get(id);
          return {id,canReplaceText,label:element.dataset.name,text:element.textContent.trim().slice(0,120),
            parent:element.parentElement?.closest("[data-eid]")?.dataset.eid,tag:element.localName,className:element.className};
        });
        const valueTarget = statValueTarget(feedback, target);
        const modelFeedback = rowTargets
          ? feedback + " Restyle every metric card in this selected visual row. Preserve the displayed labels and values."
          : feedback;
        ({patch} = await invoke("generate-patch",{
          sessionId:session?.id,feedback:modelFeedback,target:rowTargets?.[0] || modelTarget.dataset.eid,elements
        }));
        patch = verifyDesignPatch(patch,feedback,target);
        if (rowTargets && (
          patch.some((operation) => !rowTargets.includes(operation.target) || !operation.styles || operation.text !== undefined || operation.insert)
          || metricRow.some((card) => !patch.some((operation) => card.contains(targets.get(operation.target)?.element)))
        )) {
          throw new Error('Try “redesign the entire row” to apply a consistent style to these cards.');
        }
        if (metricsGrid && isStatsRowIntent(feedback) && (
          !patch.some((operation) => operation.target === "layout-metrics" && operation.insert)
          || patch.some((operation) => operation.target !== "layout-metrics" || !operation.insert)
        )) {
          throw new Error('Try “Add one more row of stats” to append cards without changing the chart.');
        }
        if (valueTarget && !patch.some((operation) => operation.target === valueTarget.dataset.eid && operation.text !== undefined)) {
          throw new Error("The model did not update the value. Try an exact number or put the new value in quotes.");
        }
        apply(patch);
      }
    }
    const elapsed = Math.round(performance.now() - started);
    status(`Preview updated in ${elapsed} ms${session ? " · Syncing…" : ""}`);
    if (cloud && session) {
      const {error} = await cloud.rpc("append_feedback_edit",{
        edit_id:id,link_id:session.id,base_revision:base,body:feedback,engine:route,operations:patch
      });
      if (error) throw new Error(error.message);
      await refresh();
    } else {
      edits.push({id,revision:base+1,feedback,route,patch});
      try { localStorage.setItem(guestMode ? guestStorage : "northwind-preview",JSON.stringify(edits)); } catch { /* Preview still works. */ }
    }
    prompt.value = "";
    closeComposer();
    frame.focus();
    if (builtInPreview) {
      openMotion({html:demoMotionDocument()});
      status("Click the animated heading or use Replay.",false,true);
    } else if (previewUrl) {
      openMotion({url:previewUrl});
      status(guestMode ? "Motion preview ready." : "Motion draft ready. Review it before saving to code.",false,true);
    } else if (metricRow.length) {
      metricRow[0].scrollIntoView({block:"nearest"});
      status("Redesigned " + metricRow.length + (metricRow.length === 1 ? " metric card." : " metric cards."),false,true);
    } else if (statsPatch) {
      metricsGrid.scrollIntoView({block:"nearest"});
      status("Added " + statsPatch.length / 3 + " stats cards.",false,true);
    } else status(`Preview updated in ${elapsed} ms`,false,true);
  } catch (error) {
    if (cloud && session) await refresh().catch(() => {});
    const message = error instanceof Error ? error.message : "Couldn’t apply that edit.";
    status(guestMode && /fetch|hosted|timed out|limit|unavailable/i.test(message)
      ? message + " Built-in edits are still available. Open Changelog for examples."
      : message,true);
  } finally {
    busy = false;
    render();
  }
});

$("share").addEventListener("click",async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    status("Session link copied.");
  } catch { status("Copy the session link from the browser address bar.",true); }
});
function showLogin() {
  $("login-status").textContent = "";
  $("login").showModal();
}
$("account").addEventListener("click",showLogin);
$("feedback-sign-in").addEventListener("click",showLogin);
$("close-login").addEventListener("click",() => $("login").close());
$("credentials").addEventListener("submit",async (event) => {
  event.preventDefault();
  const submit = event.submitter;
  if (submit) submit.disabled = true;
  try {
    const {data,error} = await cloud.auth.signInWithPassword({email:$("email").value,password:$("password").value});
    if (error) throw error;
    const ownsGuestSession = user?.is_anonymous && session?.owner_id === user.id;
    user = data.user;
    if (ownsGuestSession) {
      const page = new URL(location.href);
      page.searchParams.delete("session");
      history.replaceState(null,"",page);
    }
    await openSession();
    $("login").close();
    $("password").value = "";
    if (!composer.hidden) status("Signed in. Press Enter to apply your feedback.");
  } catch (error) { $("login-status").textContent = error.message; }
  finally { if (submit) submit.disabled = false; }
});
$("reset-demo").addEventListener("click",() => $("reset-confirm").showModal());
$("reset-confirm").addEventListener("close",() => {
  if ($("reset-confirm").returnValue !== "reset") return;
  $("reset-confirm").returnValue = "";
  edits = [];
  try { localStorage.removeItem(guestStorage); } catch {}
  prompt.value = "";
  closeComposer();
  if (!selected?.isConnected || selected.dataset.eid.startsWith("insert-")) select(targets.get(defaultTarget)?.element);
  render();
  status("Demo reset.");
});

function showGuestExamples() {
  const examples = layoutView ? [
    ["layout-traffic","Set the padding to 28px."],
    ["layout-metrics","Make this a two-column grid."],
    ["layout-metrics","Add one more row of stats."],
    ["layout-conversion-value","Redesign the entire row."],
    ["layout-export",'Add another button called "Schedule report".'],
    ["layout-title","Animate the title word by word on load, and replay it when I click it."]
  ] : [
    ["headline",'Change the headline to "Make better decisions."'],
    ["hero","Add an image to the hero area."],
    ["cta-secondary","Add another button."],
    ["headline","Animate the headline word by word on load, and replay it when I click it."]
  ];
  for (const [id,command] of examples) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = command;
    button.dataset.target = id;
    button.disabled = !targets.has(id);
    button.addEventListener("click",() => {
      const target = targets.get(id)?.element;
      if (!target || busy) return;
      target.scrollIntoView({block:"nearest"});
      openComposer(target);
      prompt.value = command;
      composer.requestSubmit();
    });
    $("example-buttons").append(button);
  }
  $("demo-examples").hidden = false;
}

$("save").addEventListener("click",async () => {
  if (!session || busy) return;
  busy = true;
  render();
  status("Saving to GitHub…");
  try {
    await invoke("save-to-code",{sessionId:session.id,revision:edits.at(-1)?.revision});
    await refresh();
    status("Saved to code.");
  } catch (error) { status(error.message,true); }
  finally { busy = false; render(); }
});

if (cloud && !guestMode) {
  (async () => {
    try {
      const current = await cloud.auth.getSession();
      if (current.error) throw current.error;
      user = current.data.session?.user;
      if (!user) {
        const guest = await cloud.auth.signInAnonymously();
        if (guest.error) throw guest.error;
        user = guest.data.user;
      }
      await openSession();
    } catch (error) {
      $("connection").textContent = "Sync unavailable";
      $("account").hidden = false;
      $("connection").textContent = "Local preview";
    } finally { loading = false; render(); }
  })();
} else {
  $("connection").textContent = guestMode ? "Guest demo · saved in this browser" : "Preview · backend setup pending";
  if (guestMode) {
    $("guest-brand").hidden = false;
    showGuestExamples();
    $("guest-switch").href = layoutView ? "/?demo=1" : "/?demo=1&view=layout";
    $("guest-switch").textContent = layoutView ? "Try the landing page" : "Try the dashboard";
    $("guest-switch").hidden = false;
  }
  try {
    const saved = JSON.parse(localStorage.getItem(guestMode ? guestStorage : "northwind-preview") || "[]");
    edits = Array.isArray(saved) ? saved.filter((edit) => edit && typeof edit.feedback === "string"
      && Number.isInteger(edit.revision) && Array.isArray(edit.patch) && edit.patch.length && edit.patch.every(Boolean)) : [];
  } catch { edits = []; }
  render();
}
