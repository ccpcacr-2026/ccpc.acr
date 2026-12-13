# AI worker (runs on the owner's PC)

Picks up requests made in the portal's **AI Assistant** panel, runs Claude Code on its own copy of the code, and sends the answer back.
It only makes outgoing HTTPS calls to the portal. No port is opened on this PC.

## One-time setup
1. Folder `E:\ccpc-ai-work` with a file `.worker.env` (NOT in git):
   ```
   AI_WORKER_TOKEN=<random secret; its sha256 is stored in public.ai_settings key worker_token_hash>
   AI_PORTAL_URL=https://ccpc.getinstigen.com
   ```
2. Claude Code installed and signed in on this PC (`claude`).
3. Node 20+ and git (with GitHub access as ccpcacr-2026).

## Run
`start-worker.cmd`  (or `node tools\ai-worker\worker.mjs`). Leave the window open; Ctrl+C stops it.

## Modes
- **Ask** (default model Haiku): Claude may only Read/Grep/Glob. It explains; it cannot change anything.
- **Change** (default model Sonnet): Claude edits a private branch `ai/job-<id>` of a fresh copy of main
  (Edit/Write only, no shell, no web). The worker then regenerates the browser bundle (`scripts/obfuscate.js`), syntax-checks,
  runs `next build`, commits, and reports the changed files, the diff and the checks. **Nothing is pushed yet.**
- The owner reviews in the chat and presses **Approve & publish** (password asked again). Only then does this worker rebase the branch onto the
  newest main (re-generating the bundle if main moved) and `git push origin HEAD:main`; Coolify deploys. **Undo** = `git revert` of that commit, pushed.
- The model for each request can be chosen in the chat (haiku / sonnet / opus).

## Safety
- The worker refuses a change that touches `.env*`, `.git`, `package.json`/lock, `next.config.*`, `android/`, key files, its own code (`tools/ai-worker`),
  the AI route and chat widget.
- Database changes are never run: the agent may only add a `migration_*.sql` file, which the owner applies.
- It works on fresh clones under `E:\ccpc-ai-work\repos\` (reset to GitHub `main` before each request). Real `.env` files are not in those clones.
- Temp files go to `E:\ccpc-ai-work\tmp`, not C:.
- It does not take a request when the PC has under 1.5 GB free memory (a change needs 2.5 GB). Windows is kept awake while it runs.
- Who may use the panel: `public.ai_settings` key `allowed_users`. Daily limit: key `daily_limit`.
