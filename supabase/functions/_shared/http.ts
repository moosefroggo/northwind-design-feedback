import {createClient} from "npm:@supabase/supabase-js@2";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function secret(name: string, fallback?: string): string {
  const value = Deno.env.get(name) || fallback;
  if (!value) throw new HttpError(503, name + " is not configured.");
  return value;
}

export function endpoint(action: (request: Request) => Promise<unknown>) {
  return async (request: Request) => {
    const origin = request.headers.get("origin");
    const origins = (Deno.env.get("APP_ORIGINS") || "http://127.0.0.1:5173").split(",").map((item) => item.trim());
    const headers = new Headers({
      "content-type":"application/json", "vary":"Origin",
      "access-control-allow-methods":"POST, OPTIONS",
      "access-control-allow-headers":"authorization, apikey, content-type, x-client-info"
    });
    if (origin && origins.includes(origin)) headers.set("access-control-allow-origin", origin);
    if (origin && !origins.includes(origin)) return new Response(null, {status:403});
    if (request.method === "OPTIONS") return new Response(null, {status:204, headers});
    if (request.method !== "POST") return new Response(null, {status:405, headers});
    try {
      return new Response(JSON.stringify(await action(request)), {headers});
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error(error instanceof Error ? error.name : "Unexpected error");
      return new Response(JSON.stringify({error: error instanceof HttpError ? error.message : "The server could not complete the request."}), {headers, status});
    }
  };
}

export async function body(request: Request) {
  const raw = await request.text();
  if (raw.length > 20_000) throw new HttpError(413, "Request too large.");
  try {
    const result = JSON.parse(raw);
    if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error();
    return result;
  } catch { throw new HttpError(400, "Expected a JSON object."); }
}

export async function authenticated(request: Request) {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) throw new HttpError(401, "Sign in first.");
  const url = secret("SUPABASE_URL");
  const client = createClient(url, secret("SUPABASE_ANON_KEY"), {
    global:{headers:{Authorization:authorization}}, auth:{persistSession:false, autoRefreshToken:false}
  });
  const {data:{user}, error} = await client.auth.getUser(authorization.slice(7));
  if (error || !user) throw new HttpError(401, "Sign in first.");
  const admin = createClient(url, secret("SUPABASE_SERVICE_ROLE_KEY"), {auth:{persistSession:false, autoRefreshToken:false}});
  return {client, user, admin};
}

export const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export function sourceProject(sessionId: string) {
  if (sessionId === Deno.env.get("LAYOUT_SESSION_ID")) {
    return {sourcePath:"public/layout.html",branch:"layout-edits",base:secret("LAYOUT_BASE_COMMIT")};
  }
  if (sessionId === Deno.env.get("DEMO_SESSION_ID")) {
    return {sourcePath:"public/northwind.html",branch:secret("GITHUB_BRANCH","design-edits"),base:secret("GITHUB_BASE_COMMIT")};
  }
  throw new HttpError(403,"Open a source-backed session before editing code.");
}


export async function consumeGuestBudget(route: "style" | "motion") {
  const admin = createClient(secret("SUPABASE_URL"),secret("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error} = await admin.rpc("consume_feedback_guest_budget",{request_kind:route});
  if (error) throw new HttpError(503,"The public demo budget is temporarily unavailable.");
  if (!data) throw new HttpError(429,"Today’s public model limit has been reached. Built-in edits still work.");
}
