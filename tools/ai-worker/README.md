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

## Safety
- Stage 1 is **ask mode only**: Claude may Read/Grep/Glob. No edits, no shell, no web.
- It works on fresh clones under `E:\ccpc-ai-work\repos\` (reset to GitHub `main` before each request). Real `.env` files are not in those clones.
- Temp files go to `E:\ccpc-ai-work\tmp`, not C:.
- It does not take a request when the PC has under 1.5 GB free memory. Windows is kept awake while it runs.
- Who may use the panel: `public.ai_settings` key `allowed_users`. Daily limit: key `daily_limit`.
