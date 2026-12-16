# Crowd Vote Worker (Cloudflare Workers + D1)

Free-tier vote counter (`GET /votes`, `POST /votes`) for `index.html` with zero secrets committed to the repository.

## Deploy once from `worker/`

```bash
npx wrangler login
npx wrangler d1 create zhezhe-votes
# Paste the returned database_id into wrangler.toml
npx wrangler d1 execute zhezhe-votes --remote --file=schema.sql
npx wrangler deploy
```

Note: Update `ALLOWED_ORIGINS` in `wrangler.toml` if your GitHub Pages origin differs from `https://kevincheng6.github.io`.
