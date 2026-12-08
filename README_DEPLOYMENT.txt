SpeaCoach deployment patch

- auth.py: fixes __future__ import placement; retains .env loading.
- history.py: current PostgreSQL/Neon history implementation, unchanged.
- app.js: current frontend script, unchanged.
- requirements.txt: adds psycopg[binary] and python-dotenv.

Before deployment:
1. Set DATABASE_URL in the backend host to the Neon PostgreSQL connection string.
2. app.js uses relative /api/... paths. For Vercel frontend + separate Render backend,
   configure a Vercel rewrite/proxy for /api/* to the Render backend URL. This keeps API
   calls same-origin in the browser and supports the session cookie more reliably.
3. Confirm the backend exposes /api/auth/*, /api/history*, /api/health, and /api/analyze.
4. The backend entrypoint/server file still needs review before deployment.
