# Dedicated identity for the GitHub MCP server

1. Create a GitHub App (or a bot account) for panda-ai-mcp. Do not use your personal account.
2. Install it only on the repositories it needs (e.g. `panda-ai-mcp`).
3. Grant the minimum permissions: Contents read (and write only if needed), Metadata read.
4. Store the app's private key or token in a secret manager. Rotate it on a schedule (e.g. every 90 days).
5. Review installed repositories and permissions every quarter. Remove any that are unused.
