import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createApp } from './app.ts';
import { DatabaseStore, REQUIRED_SUPABASE_TABLES } from './db.ts';

function createMockSupabaseClient(
  tableErrors: Record<string, { code?: string; message: string } | null> = {}
): SupabaseClient {
  const client = {
    from(table: string) {
      const err = tableErrors[table] ?? null;
      return {
        select() {
          return {
            limit: async () => ({ data: err ? null : [], error: err }),
            eq() {
              return {
                maybeSingle: async () => ({ data: null, error: err }),
              };
            },
            order: async () => ({ data: err ? null : [], error: err }),
          };
        },
      };
    },
  };
  return client as unknown as SupabaseClient;
}

test('SQL migrations declare all 11 required tables, RLS policies, indexes, and triggers', () => {
  const initSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/001_initial_schema.sql'),
    'utf8'
  );
  const rlsSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/002_rls_and_storage.sql'),
    'utf8'
  );

  for (const table of REQUIRED_SUPABASE_TABLES) {
    assert.ok(
      initSql.includes(`CREATE TABLE IF NOT EXISTS public.${table}`),
      `Missing CREATE TABLE for public.${table}`
    );
    assert.ok(
      rlsSql.includes(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`),
      `Missing ENABLE ROW LEVEL SECURITY for public.${table}`
    );
  }

  assert.ok(initSql.includes('CREATE OR REPLACE FUNCTION public.set_updated_at()'));
  assert.ok(initSql.includes('CREATE TRIGGER trg_lost_reports_updated_at'));
  assert.ok(initSql.includes('CREATE TRIGGER trg_verification_sessions_updated_at'));
  assert.ok(initSql.includes('CREATE OR REPLACE FUNCTION public.handle_new_auth_user()'));
  assert.ok(initSql.includes('CREATE TRIGGER on_auth_user_created'));
  assert.ok(rlsSql.includes('SET search_path = public'));
  assert.ok(rlsSql.includes('verification_questions_select_staff_only'));
  assert.ok(rlsSql.includes('verification_sessions_select_authorized'));
});

test('DatabaseStore detects complete vs partial Supabase schemas across all 11 tables', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lfd-sb-check-'));
  try {
    const completeStore = new DatabaseStore({
      dataDir: path.join(tmpDir, 'complete'),
      isProd: false,
      supabaseClient: createMockSupabaseClient(),
    });
    assert.equal(await completeStore.isSupabaseReady(), true);
    assert.deepEqual(completeStore.getMissingSupabaseTables(), []);
    assert.equal(completeStore.isSupabaseSchemaMissing(), false);
    assert.equal(completeStore.getSupabaseStatus().connected, true);

    // Simulate profiles existing, while downstream tables are missing in PostgREST schema cache
    const partialStore = new DatabaseStore({
      dataDir: path.join(tmpDir, 'partial'),
      isProd: false,
      supabaseClient: createMockSupabaseClient({
        profiles: null,
        verification_questions: {
          code: 'PGRST205',
          message: "Could not find the table 'public.verification_questions' in the schema cache",
        },
        agent_execution_logs: {
          code: '42P01',
          message: 'relation "public.agent_execution_logs" does not exist',
        },
      }),
    });

    assert.equal(await partialStore.isSupabaseReady(), false);
    assert.deepEqual(partialStore.getMissingSupabaseTables(), [
      'verification_questions',
      'agent_execution_logs',
    ]);
    assert.equal(partialStore.isSupabaseSchemaMissing(), true);
    const status = partialStore.getSupabaseStatus();
    assert.equal(status.configured, true);
    assert.equal(status.connected, false);
    assert.match(status.error || '', /verification_questions, agent_execution_logs/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Production mode refuses silent fallback to local demo storage when unconfigured or schema missing', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lfd-prod-guard-'));
  try {
    // 1) Unconfigured production store
    const unconfiguredDir = path.join(tmpDir, 'unconfigured');
    const unconfiguredStore = new DatabaseStore({
      dataDir: unconfiguredDir,
      isProd: true,
      supabaseClient: null,
    });

    assert.equal(unconfiguredStore.isProductionStrictMode(), true);
    assert.equal(fs.existsSync(path.join(unconfiguredDir, 'detective-db.json')), false);
    await assert.rejects(() => unconfiguredStore.listLostReports(), /503|Supabase|production/i);

    const appUnconfigured = createApp({
      store: unconfiguredStore,
      aiClient: null,
      enableRateLimit: false,
    });
    const srv1 = appUnconfigured.listen(0);
    const addr1 = srv1.address() as AddressInfo;
    try {
      const health = await fetch(`http://127.0.0.1:${addr1.port}/api/health`);
      assert.equal(health.status, 503);
      const healthBody = (await health.json()) as { ok: boolean; database: string };
      assert.equal(healthBody.ok, false);
      assert.equal(healthBody.database, 'unavailable');

      const caps = await fetch(`http://127.0.0.1:${addr1.port}/api/capabilities`);
      assert.equal(caps.status, 200);
      const capsBody = (await caps.json()) as { persistence_mode: string; supabase_error: string };
      assert.equal(capsBody.persistence_mode, 'unconfigured');
      assert.match(capsBody.supabase_error, /SUPABASE_URL/);

      const stats = await fetch(`http://127.0.0.1:${addr1.port}/api/stats`);
      assert.equal(stats.status, 503);
      assert.equal(fs.existsSync(path.join(unconfiguredDir, 'detective-db.json')), false);
    } finally {
      await new Promise<void>((resolve) => srv1.close(() => resolve()));
    }

    // 2) Production store with incomplete Supabase schema
    const partialDir = path.join(tmpDir, 'partial');
    const partialStore = new DatabaseStore({
      dataDir: partialDir,
      isProd: true,
      supabaseClient: createMockSupabaseClient({
        verification_questions: {
          code: 'PGRST205',
          message: "Could not find the table 'public.verification_questions' in the schema cache",
        },
      }),
    });
    const appPartial = createApp({
      store: partialStore,
      aiClient: null,
      enableRateLimit: false,
    });
    const srv2 = appPartial.listen(0);
    const addr2 = srv2.address() as AddressInfo;
    try {
      const health = await fetch(`http://127.0.0.1:${addr2.port}/api/health`);
      assert.equal(health.status, 503);
      const healthBody = (await health.json()) as { missing_tables: string[] };
      assert.deepEqual(healthBody.missing_tables, ['verification_questions']);

      const caps = await fetch(`http://127.0.0.1:${addr2.port}/api/capabilities`);
      const capsBody = (await caps.json()) as {
        persistence_mode: string;
        supabase_needs_migration: boolean;
        supabase_missing_tables: string[];
      };
      assert.equal(capsBody.persistence_mode, 'unconfigured');
      assert.equal(capsBody.supabase_needs_migration, true);
      assert.deepEqual(capsBody.supabase_missing_tables, ['verification_questions']);

      const demoAttempt = await fetch(`http://127.0.0.1:${addr2.port}/api/auth/demo-login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ email: 'maya.chen@campus.edu' }),
      });
      assert.equal(demoAttempt.status, 503);
      assert.equal(fs.existsSync(path.join(partialDir, 'detective-db.json')), false);
    } finally {
      await new Promise<void>((resolve) => srv2.close(() => resolve()));
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
