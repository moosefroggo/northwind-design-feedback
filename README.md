# Northwind Design Feedback

Click a tagged element or press `/`, enter feedback, and see the result in the page. A strict subset of the prototype’s rules runs immediately in the browser. Supabase stores patches and syncs collaborators who open the same session link. A hosted model handles other requests. The demo owner can commit the previewed edits to `public/northwind.html` on a dedicated GitHub branch.

## Run the editor

Use Node 22. Run `npm ci` and `npm run dev`. Run `npm run build` to produce the static site in `dist/`.

`public/config.js` contains the project URL, publishable browser key, and repository name. For a separate project, replace those values or use the Vite variables in `.env.example`. The application uses the bundled Northwind HTML as its preview baseline and replays the session’s changes against it.

## Provision the backend

1. Apply `supabase/migrations/202612100001_feedback.sql` once to a fresh Supabase project. The hackathon project already received this schema through the SQL Editor. If switching that project to CLI-managed migrations, record it as applied before running a database push.
2. Create a confirmed email/password demo-owner account in Supabase Auth. People with accounts can collaborate using the session link. Enable anonymous sign-ins only if the demo should allow guest sessions.
3. Sign in as the demo owner, open a new session, and copy its UUID from the `session` query parameter. The configured owner is the only user who can call the model or save a commit. A session link gives the recipient collaborative editing access, so share it with intended collaborators.
4. Configure the following in Supabase Edge Function secrets.

| Secret | Value |
| --- | --- |
| `APP_ORIGINS` | Comma-separated editor origins, including any local origin used for testing |
| `DEMO_OWNER_EMAIL` | Confirmed email of the demo owner |
| `DEMO_SESSION_ID` | UUID of the source-backed demo session |
| `OPENROUTER_API_KEY` | OpenRouter API key, preferably with a per-key spend cap |
| `OPENROUTER_MODEL` | Optional, defaults to `qwen/qwen3.5-9b` |
| `GITHUB_REPO` | `moosefroggo/northwind-design-feedback` for the current demo |
| `GITHUB_TOKEN` | Fine-grained token for this repository with Contents read/write |
| `GITHUB_BRANCH` | `design-edits` by default |
| `GITHUB_BASE_COMMIT` | `0880d9a38e53afd254d8b5eb1096bcdf04266ef5` for the current demo |

5. Run `npx supabase functions deploy generate-patch --project-ref gmycafxjdfytpuyjviom` and `npx supabase functions deploy save-to-code --project-ref gmycafxjdfytpuyjviom` after signing in with the Supabase CLI. Both functions authenticate users with Supabase Auth inside the handler.
6. Open the editor twice with the same session link. Verify a rule-based edit, a hosted model edit, and a GitHub commit via **Save to code**.

The hosted MVP supports text replacement on text-only elements and validated CSS edits on tagged elements. The writer checks that the selected GitHub branch still has the expected source before updating it. A conflict leaves the preview edits available in the Supabase session.
