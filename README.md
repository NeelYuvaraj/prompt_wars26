# The Lost & Found Detective

An AI-powered multi-agent campus Lost & Found platform that connects people who have lost belongings with people who have found them using automated vision extraction, weighted cross-matching, confidential ownership verification, and authorized recovery workflows.

## Architecture Overview

- **Frontend**: React, Vite, TypeScript, Tailwind CSS, React Router, Recharts, Lucide React
- **Backend**: Node.js, Express, TypeScript, Zod validation, Multer secure file upload, Rate Limiting
- **AI Multi-Agent System** (`@google/genai` on server-side only):
  1. **Image Intelligence Agent** (`server/agents/imageAgent.ts`): Extracts visual object type, category, primary/secondary colours, brand markings, shape, and distinctive characteristics once per image hash (`item_image_analysis` cache).
  2. **Matching Agent** (`server/agents/matchingAgent.ts` & `src/shared/matchingMath.ts`): Weighted scoring algorithm (35% image attributes, 25% description similarity, 20% category & features, 10% location proximity, 10% time proximity) with Gemini reasoning above threshold.
  3. **Verification Agent** (`server/agents/verificationAgent.ts`): Generates non-leaking ownership questions from confidential owner notes and evaluates claimant answers while flagging uncertain or mismatched claims for staff review.
  4. **Notification Agent** (`server/agents/notificationAgent.ts`): Dispatches persistent in-app alerts for potential matches, verification requests, evaluation results, and recovery confirmations.
  5. **Orchestrator Agent** (`server/agents/orchestratorAgent.ts`): Deterministic workflow coordinator logging every agent action to `agent_execution_logs`.
- **Database & Storage**:
  - Full Supabase PostgreSQL schema & Row Level Security migrations in `supabase/migrations/`.
  - Built-in persistent local Demo Database (`data/detective-db.json`) + labelled Demo AI Mode when external Supabase/Gemini credentials are not yet configured, enabling immediate demonstration.

## Environment Variables

Copy `.env.example` to `.env` and configure:

- `GEMINI_API_KEY`: Server-side Gemini API key for live vision analysis and structured reasoning. If omitted, the app runs in clearly-labelled **Demo AI Mode**.
- `GEMINI_MODEL`: Defaults to `gemini-4-hydrogen`.
- `MATCH_THRESHOLD`: Defaults to `0.55` (minimum weighted score to record a potential match).
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`: Optional Supabase credentials. When set, the backend automatically switches from Local Demo Database to Supabase PostgreSQL + Supabase Storage (`item-images` bucket).

## Supabase Setup

1. Create a new Supabase project.
2. Run the SQL migrations in order inside the Supabase SQL Editor (or via Supabase CLI):
   - `supabase/migrations/001_initial_schema.sql`
   - `supabase/migrations/002_rls_and_storage.sql`
3. Add `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to your environment secrets.

## Local Development & Verification

```bash
npm install
npm run dev       # Starts Express + Vite on http://localhost:3000
npm run lint      # TypeScript typecheck
npm run build     # Builds production frontend bundle to dist/
```

Run unit tests:

```bash
npx --yes tsx --test src/shared/matchingMath.test.ts src/shared/verificationMath.test.ts
```

## Production Deployment

1. Build the frontend bundle: `npm run build`
2. Set `NODE_ENV=production` and configure your environment secrets (`GEMINI_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`).
3. Start the server: `npx tsx server.ts` (or compiled server entrypoint) listening on port `3000`.
