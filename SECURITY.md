# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Report them privately through
GitHub: **Security → Report a vulnerability** on this repository. You'll get an acknowledgement
within a few days. Please give us reasonable time to release a fix before disclosing.

## Supported versions

Boardy is pre-1.0. Only the latest release on `main` receives fixes.

## Self-hosting checklist

- Set `API_SECRET_KEY` to a random value of at least 32 characters
  (`python -c "import secrets; print(secrets.token_hex(32))"`). The API refuses to start
  without one when `DEBUG=false`.
- Run with `DEBUG=false` in production (it also disables the interactive API docs).
- Change every default password in `docker-compose.yml` (Postgres, MinIO).
- Serve over HTTPS behind a reverse proxy.

## Known historical issue

The early prototype committed a Liveblocks development key (commits `36aaec4` and `51c29d6`).
That key has been revoked and is unusable. Only those two commits are allowlisted in
`.gitleaks.toml`.
