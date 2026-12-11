import {randomBytes} from "node:crypto";
import "../public/config.js";

const backend = globalThis.NORTHWIND_CONFIG;
const productionOrigin = "https://northwind-design-feedback.vercel.app";
const localOrigin = "http://127.0.0.1:5173";
const publicOrigin = "https://anyone-can-design.vercel.app";
const allowedOrigins = new Set([productionOrigin,publicOrigin,localOrigin]);
const contentPolicy = [
  "default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com", "img-src data: " + productionOrigin, "base-uri 'none'", "form-action 'none'",
  "frame-ancestors " + [productionOrigin,publicOrigin,localOrigin].join(" ")
].join("; ");

function serverSource(key) {
  return `import {createServer} from "node:http";
import {readFileSync} from "node:fs";
const html = readFileSync("/vercel/sandbox/preview.html");
createServer((request,response) => {
  if (request.method !== "GET" || request.url !== ${JSON.stringify("/" + key)}) {
    response.writeHead(404).end(); return;
  }
  response.writeHead(200,${JSON.stringify({
    "Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store",
    "Content-Security-Policy":contentPolicy,"Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"
  })}).end(html);
}).listen(3000,"0.0.0.0");
`;
}

export default async function handler(request,response) {
  const origin = request.headers.origin;
  if (origin && !allowedOrigins.has(origin)) return response.status(403).json({error:"This preview origin is unavailable."});
  if (origin) response.setHeader("Access-Control-Allow-Origin",origin);
  response.setHeader("Vary","Origin");
  response.setHeader("Access-Control-Allow-Headers","Authorization, Content-Type");
  response.setHeader("Access-Control-Allow-Methods","POST, OPTIONS");
  if (request.method === "OPTIONS") return response.status(204).end();
  if (request.method !== "POST") return response.status(405).end();
  const authorization = request.headers.authorization;
  const input = request.body;
  if (!input || typeof input !== "object" || Array.isArray(input)) return response.status(400).json({error:"Expected a JSON request."});
  if (input.guest !== true && !authorization?.startsWith("Bearer ")) return response.status(401).json({error:"Sign in to edit source."});
  const encoded = JSON.stringify(input);
  if (encoded.length > (input.guest === true ? 17500 : 2500)) return response.status(413).json({error:"The motion request is too long."});

  let sandbox;
  try {
    const result = await fetch(backend.supabaseUrl + "/functions/v1/" + (input.guest === true ? "guest-motion" : "generate-motion"),{
      method:"POST",signal:AbortSignal.timeout(55_000),
      headers:{...(authorization ? {authorization} : {}),apikey:backend.supabaseKey,"content-type":"application/json"},
      body:encoded
    });
    const draft = await result.json().catch(() => ({}));
    if (!result.ok) return response.status(result.status).json({error:draft.error || "Supabase could not prepare the motion preview."});
    if (typeof draft.html !== "string" || draft.html.length > 500_000) return response.status(502).json({error:"The edited source could not be previewed."});

    const {Sandbox} = await import("@vercel/sandbox");
    sandbox = await Sandbox.create({runtime:"node22",ports:[3000],timeout:300_000,networkPolicy:"deny-all"});
    const key = randomBytes(24).toString("hex");
    await sandbox.writeFiles([
      {path:"preview.html",content:Buffer.from(draft.html)},
      {path:"serve.mjs",content:Buffer.from(serverSource(key))}
    ]);
    await sandbox.runCommand({cmd:"node",args:["serve.mjs"],detached:true});
    const previewUrl = new URL("/" + key,sandbox.domain(3000)).href;
    for (let attempt=0; attempt<12; attempt++) {
      const probe = await fetch(previewUrl,{signal:AbortSignal.timeout(2200)}).catch(() => null);
      if (probe?.ok) return response.status(200).json({previewUrl,patch:draft.patch});
      await new Promise((resolve) => setTimeout(resolve,300));
    }
    throw new Error("The preview server did not start.");
  } catch (error) {
    if (sandbox) await sandbox.stop().catch(() => {});
    console.error("Motion preview error",error?.name,error?.message);
    return response.status(502).json({error:"The isolated preview could not start. Try again in a moment."});
  }
}
