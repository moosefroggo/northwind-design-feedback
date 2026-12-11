import {parse} from "npm:parse5@8";
import {generate, lexer, parse as parseCss} from "npm:css-tree@3.1.0";
import {authenticated, body, endpoint, HttpError, secret, uuid} from "../_shared/http.ts";
import {patchSource} from "../_shared/source.js";

const sourcePath = "public/northwind.html";
const supports = (property: string, value: string) => !lexer.matchProperty(property, value).error;
const decode = (value: string) => new TextDecoder().decode(Uint8Array.from(atob(value.replace(/\s/g, "")), (c) => c.charCodeAt(0)));
const encode = (value: string) => btoa(Array.from(new TextEncoder().encode(value), (byte) => String.fromCharCode(byte)).join(""));

Deno.serve(endpoint(async (request) => {
  const {client, user, admin} = await authenticated(request);
  const {sessionId, revision} = await body(request);
  if (!uuid.test(sessionId) || !Number.isInteger(revision) || revision < 1 || revision > 200) throw new HttpError(400, "Select a revision to save.");
  if (sessionId !== secret("DEMO_SESSION_ID") || user.email?.toLowerCase() !== secret("DEMO_OWNER_EMAIL").toLowerCase() || !user.email_confirmed_at) {
    throw new HttpError(403, "Sign in as the demo owner and open the source-backed session.");
  }
  const {data:session} = await client.from("feedback_sessions").select("revision,saved_revision,saved_commit").eq("id",sessionId).maybeSingle();
  if (!session || session.revision < revision) throw new HttpError(409, "Sync the session before saving.");
  if (session.saved_revision >= revision && session.saved_commit) return {commit:session.saved_commit, revision:session.saved_revision};

  const repo = secret("GITHUB_REPO");
  const branch = secret("GITHUB_BRANCH", "design-edits");
  const base = secret("GITHUB_BASE_COMMIT");
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^[a-f0-9]{40}$/.test(base)) throw new HttpError(503, "Check the GitHub repository and base commit settings.");
  const url = "https://api.github.com/repos/" + repo;
  async function github(path: string, options: RequestInit = {}) {
    const response = await fetch(url + path, {
      ...options, signal:AbortSignal.timeout(10_000),
      headers:{authorization:"Bearer " + secret("GITHUB_TOKEN"),accept:"application/vnd.github+json","content-type":"application/json"}
    }).catch(() => { throw new HttpError(502, "GitHub timed out. Retry the save."); });
    if (response.status === 409 || response.status === 422) throw new HttpError(409, "The GitHub branch changed. Refresh, then try again.");
    if (!response.ok) throw new HttpError(502, "GitHub could not access the configured file or branch.");
    return response.json();
  }
  const path = "/contents/" + sourcePath;
  const {data:edits, error} = await client.from("feedback_edits").select("revision,patch").eq("session_id", sessionId)
    .lte("revision",revision).order("revision");
  if (error || edits?.length !== revision) throw new HttpError(409, "Some edits are missing. Refresh before saving.");
  const [original, current] = await Promise.all([github(path + "?ref=" + base), github(path + "?ref=" + encodeURIComponent(branch))]);
  const originalHtml = decode(original.content);
  const render = (limit: number) => patchSource(originalHtml, edits.slice(0,limit).map((edit) => edit.patch),
    {parse, parseCss, generateCss:generate, supports});
  let html: string;
  try { html = render(revision); }
  catch (error) { throw new HttpError(422, error instanceof Error ? error.message : "The edit could not be written to source."); }

  const currentHtml = decode(current.content);
  const marker = "Northwind feedback " + sessionId + " revision ";
  let commit: string | undefined;
  if (currentHtml === originalHtml) {
    if (html === originalHtml) throw new HttpError(422, "This revision produces no source change.");
    if (session.saved_revision > 0) throw new HttpError(409, "The source file was reset on GitHub.");
  } else {
    // Only advance a branch that still contains the latest app-generated file.
    // This also lets a retry recover a commit after an interrupted DB update.
    const [latest] = await github("/commits?sha=" + encodeURIComponent(branch) + "&path=" + sourcePath + "&per_page=1");
    const message = latest?.commit?.message || "";
    const prior = message.startsWith(marker) ? Number(message.slice(marker.length)) : -1;
    if (!Number.isInteger(prior) || prior < 1 || prior > revision || currentHtml !== render(prior)) {
      throw new HttpError(409, "The source file changed outside this session.");
    }
    if (currentHtml === html) commit = latest.sha;
  }
  if (!commit) {
    const result = await github(path, {method:"PUT",body:JSON.stringify({
      message:marker + revision, content:encode(html), sha:current.sha, branch
    })});
    commit = result.commit.sha;
  }
  const updated = await admin.from("feedback_sessions").update({saved_revision:revision,saved_commit:commit})
    .eq("id",sessionId).lt("saved_revision",revision);
  if (updated.error) throw new HttpError(502, "GitHub accepted the commit. Retry to update the session.");
  return {commit, revision};
}));
