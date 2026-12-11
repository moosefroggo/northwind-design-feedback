import {createClient} from "@supabase/supabase-js";
import {validatePatch} from "../supabase/functions/_shared/patch.js";
import {localPatch} from "./rules.js";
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
let selected, hovered, user, session, channel, requestedSession;
let edits = [], busy = false, loading = !!cloud, syncVersion = 0;

function status(text, error = false) {
  $("status").textContent = text;
  $("status").classList.toggle("error", error);
}

function select(element, focus = false) {
  if (!element) return;
  selected?.removeAttribute("data-feedback-selected");
  selected = element;
  element.setAttribute("data-feedback-selected", "");
  $("target").textContent = element.dataset.name || element.dataset.eid;
  $("apply").disabled = loading || busy;
  if (focus) {
    prompt.focus({preventScroll:true});
    if (matchMedia("(max-width:820px)").matches) prompt.scrollIntoView({block:"nearest"});
  }
}

function shortcut(event) {
  if (event.key !== "/" || event.ctrlKey || event.metaKey || /^(INPUT|TEXTAREA)$/.test(event.target.tagName)) return;
  event.preventDefault();
  select(hovered || selected || targets.get("headline")?.element, true);
}
document.addEventListener("keydown", shortcut);

frame.addEventListener("load", () => {
  const page = frame.contentDocument;
  const style = page.createElement("style");
  style.textContent = "[data-eid]{cursor:crosshair}[data-eid]:hover{outline:1px dashed #936c08;outline-offset:3px}[data-feedback-selected]{outline:2px solid #88650f;outline-offset:4px}";
  page.head.append(style);
  targets.clear();
  originals.clear();
  for (const element of page.querySelectorAll("main [data-eid]")) {
    targets.set(element.dataset.eid,{element,canReplaceText:element.childElementCount === 0});
    originals.set(element.dataset.eid,{style:element.getAttribute("style"),text:element.textContent});
  }
  page.addEventListener("pointerover", (event) => { hovered = event.target.closest("[data-eid]"); });
  page.addEventListener("pointerleave", () => { hovered = null; });
  page.addEventListener("keydown", shortcut);
  page.addEventListener("click", (event) => {
    const target = event.target.closest("[data-eid]");
    if (target || event.target.closest("a")) event.preventDefault();
    if (target) select(target, true);
  });
  select(targets.get("headline")?.element);
  render();
}, {once:true});
frame.src = new URL("northwind.html", window.location.href).href;

function verify(patch) { return validatePatch(patch, targets, (property,value) => CSS.supports(property,value)); }

function apply(patch) {
  for (const operation of verify(patch)) {
    const {element} = targets.get(operation.target);
    if (operation.text !== undefined) element.textContent = operation.text;
    for (const [property,value] of Object.entries(operation.styles || {})) element.style.setProperty(property,value);
  }
}

function render() {
  for (const [id,{element,canReplaceText}] of targets) {
    const original = originals.get(id);
    if (canReplaceText && element.textContent !== original.text) element.textContent = original.text;
    if (original.style === null) element.removeAttribute("style");
    else element.setAttribute("style",original.style);
  }
  if (targets.size > 0) for (const edit of edits) {
    try { apply(edit.patch); } catch { /* Invalid historical rows cannot change the preview. */ }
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
  $("source").hidden = edits.length === 0;
  $("diff").textContent = edits.slice(-8).map((edit) =>
    edit.patch.map((op) => [`[data-eid="${op.target}"]`,
      ...Object.entries(op.styles || {}).map(([k,v]) => `  ${k}: ${v};`),
      ...(op.text === undefined ? [] : ["  text = " + JSON.stringify(op.text)])
    ].join("\n")).join("\n")
  ).join("\n\n");
  const canSave = !!(session && user && !user.is_anonymous && user.id === session.owner_id);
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
  const {data,error} = await cloud.functions.invoke(name,{body});
  if (!error) return data;
  const details = await error.context?.json?.().catch(() => null);
  throw new Error(details?.error || "The hosted service could not complete the request.");
}

$("feedback").addEventListener("submit", async (event) => {
  event.preventDefault();
  const feedback = prompt.value.trim(), target = selected;
  if (!target || !feedback || busy || loading) return;
  const base = edits.at(-1)?.revision || 0;
  const id = crypto.randomUUID(), started = performance.now();
  busy = true;
  render();
  try {
    let patch = localPatch(feedback,target);
    let route = "rule";
    if (patch) {
      try {
        const before = [target.textContent,target.style.cssText];
        apply(patch);
        if (before[0] === target.textContent && before[1] === target.style.cssText) throw new Error();
      } catch { patch = null; }
    }
    if (!patch) {
      if (!cloud) throw new Error("Hosted model setup is pending. Try “make it bigger” or “rounder corners” for now.");
      if (!session) throw new Error("Reconnect to the shared session to use the hosted model.");
      route = "model";
      status("Generating an edit…");
      const elements = [...targets].map(([id,{element,canReplaceText}]) =>
        ({id,canReplaceText,label:element.dataset.name,text:element.textContent.trim().slice(0,120)}));
      ({patch} = await invoke("generate-patch",{sessionId:session.id,feedback,target:target.dataset.eid,elements}));
      apply(patch);
    }
    const elapsed = Math.round(performance.now() - started);
    status(`Preview updated in ${elapsed} ms${cloud ? " · Syncing…" : ""}`);
    if (cloud) {
      if (!session) throw new Error("Reconnect to save your shared edit.");
      const {error} = await cloud.rpc("append_feedback_edit",{
        edit_id:id,link_id:session.id,base_revision:base,body:feedback,engine:route,operations:patch
      });
      if (error) throw new Error(error.message);
      await refresh();
    } else {
      edits.push({id,revision:base+1,feedback,route,patch});
      try { localStorage.setItem("northwind-preview",JSON.stringify(edits)); } catch { /* Preview still works. */ }
    }
    prompt.value = "";
    status(`Preview updated in ${elapsed} ms`);
  } catch (error) {
    if (cloud && session) await refresh().catch(() => {});
    status(error.message,true);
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
$("account").addEventListener("click",() => $("login").showModal());
$("close-login").addEventListener("click",() => $("login").close());
$("credentials").addEventListener("submit",async (event) => {
  event.preventDefault();
  const submit = event.submitter;
  if (submit) submit.disabled = true;
  try {
    const {data,error} = await cloud.auth.signInWithPassword({email:$("email").value,password:$("password").value});
    if (error) throw error;
    user = data.user;
    // Reuse an explicitly shared session, or create a new owner session after sign-in.
    if (user.id !== session?.owner_id && user.id !== userFromLink) {
      if (createdAsGuest) {
        const page = new URL(location.href);
        page.searchParams.delete("session");
        history.replaceState(null,"",page);
      }
    }
    await openSession();
    $("login").close();
    $("password").value = "";
  } catch (error) { $("login-status").textContent = error.message; }
  finally { if (submit) submit.disabled = false; }
});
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

const arrivedWithLink = new URL(location.href).searchParams.has("session");
let createdAsGuest = false;
let userFromLink;
if (cloud) {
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
      createdAsGuest = !arrivedWithLink && user.is_anonymous;
      userFromLink = arrivedWithLink ? user.id : undefined;
      await openSession();
    } catch (error) {
      $("connection").textContent = "Sync unavailable";
      $("account").hidden = false;
      status(error.message,true);
    } finally { loading = false; render(); }
  })();
} else {
  $("connection").textContent = "Preview · backend setup pending";
  try { edits = JSON.parse(localStorage.getItem("northwind-preview") || "[]"); } catch { edits = []; }
  render();
}
