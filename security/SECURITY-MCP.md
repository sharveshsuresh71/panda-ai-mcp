# MCP security guide for panda-ai-mcp

No single control stops prompt injection. The goal is to limit the damage if it happens.
Use these layers together.

## 1. System level (machine, org, runtime)

- **Authentication.** Prefer OAuth 2.0 over long-lived tokens. If you need a token, use a fine-grained PAT, not a classic one.
- **Token storage.** Keep tokens in a secret manager or the platform credential store, never in source code. Rotate them regularly (a common guide suggests every 90 days).
- **Sandboxing.** Run local MCP servers as a non-root user with a read-only filesystem except for one working folder. Never mount host credentials. Limit filesystem, network and system access.
- **Network.** Use an egress proxy that enforces outbound rules. Use HTTPS for every OAuth-related URL.
- **Supply chain.** Pin exact versions (e.g. `@1.2.3`, never `@latest`). Do not approve MCP servers from unknown sources. Scan third-party servers before use.
- **Enterprise allowlist.** Use `allowedMcpServers` and `deniedMcpServers` in managed settings. Match servers by `serverUrl` or `serverCommand`, not by name, since names can be changed. See `examples/managed-settings.example.json`.
- **Gateway.** If agents write to production systems, put an MCP gateway in front to enforce tool choice, approvals and credential brokering.

## 2. Repo level (GitHub MCP server)

- **Token scope.** Limit fine-grained tokens to the repositories a task needs, not the whole organization. Ask for the minimum scopes. Avoid broad `repo` access for read-only work.
- **Toolsets.** Enable only the toolsets the agent uses. Use read-only mode where writes are not needed. Exclude merge and delete tools.
- **Config protection.** Protect MCP config files (`.mcp.json`, `.github/copilot/mcp.json`) with rulesets and CODEOWNERS. See `github/CODEOWNERS.example`.
- **Untrusted content.** Treat issues, PRs and the `.git/` directory of shared repos as untrusted input. They can carry indirect prompt injection. Run the server under an account limited to the intended repo.
- **Runtime checks.** Inspect tool results for injection and mask secrets. Built-in filters are best-effort only.
- **Audit.** Review permissions and repo access regularly. Revoke unused token permissions.

## 3. Built-in safeguard

The GitHub MCP server requires authentication and follows GitHub's permission model. It cannot reach anything the authenticated user or app could not already reach through the API. So a narrowly scoped identity is the most important single control. Use a dedicated bot account or a GitHub App with access only to the repos it needs. See `examples/github-app-setup.md`.

## 4. panda-ai-mcp specifics

- `PANDA_MCP_TOKEN` must be set in production. Without it the `/mcp` endpoint is open.
- `GODOT_AI_MCP_URL` points to a local godot-ai server. Keep it on localhost or a private network. Never point it at an untrusted host.
- `vendor/` holds third-party code. Review it before running any tool that executes project files (the Godot addons, native builds, `scripts/build-native.mjs`).
- Never commit `.env`. `.gitignore` already excludes it.
- `native/bin/` is built locally with `npm run build:native`. Do not commit binaries.

## 5. Checklist

- [ ] Token stored in a secret manager, not in the repo
- [ ] Fine-grained token, limited to one repo, minimum scopes
- [ ] Bot account or GitHub App with only the needed repos
- [ ] Toolsets limited; read-only where possible
- [ ] Version pinned for every MCP server and dependency
- [ ] `PANDA_MCP_TOKEN` set in production
- [ ] `.mcp.json` and `.github/copilot/mcp.json` protected by CODEOWNERS or rulesets
- [ ] `GODOT_AI_MCP_URL` only points to a trusted local or private host
- [ ] Token rotation date noted; old tokens revoked
