'use strict';

// A database export's claim and its download ticket, kept on its own
// db_exports row (services/db-export.js), against the full PostgreSQL
// schema: one dump at a time on any process, a dump whose process went away
// released once its heartbeat lapses, a boot that leaves a live dump on
// another process alone, and a ticket issued by one process redeemed by
// another, once, by its own admin. Both were in one process's memory.
//
// Run with: TEST_DATABASE_URL=postgres://… node --test tests/db-export-postgres.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { Pool } = require('pg');

const DSN = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';

test('an export is claimed and ticketed on its row, wherever it is asked', { timeout: 60000 }, async (t) => {
  const admin = new Pool({ connectionString: DSN, connectionTimeoutMillis: 2000 });
  try { await admin.query('SELECT 1'); } catch (err) {
    await admin.end();
    if (process.env.TEST_DATABASE_URL) throw err;
    t.skip('PostgreSQL unavailable; set TEST_DATABASE_URL to require this check'); return;
  }
  const dbName = 'db_export_' + crypto.randomBytes(6).toString('hex');
  // The whole schema, copied from a template (tests/lib/schema-db.js).
  await require('./lib/schema-db').create(admin, dbName);
  const url = new URL(DSN); url.pathname = '/' + dbName;
  // Two processes: two pools on one database.
  const one = new Pool({ connectionString: String(url), max: 4 });
  const two = new Pool({ connectionString: String(url), max: 4 });
  t.after(async () => {
    await one.end();
    await two.end();
    await admin.query(`DROP DATABASE ${dbName}`);
    await admin.end();
  });
  const dbExport = require('../src/services/db-export');

  const { rows: [u] } = await one.query(`INSERT INTO users (username, password) VALUES ('ada', 'x') RETURNING id`);
  const { rows: [v] } = await one.query(`INSERT INTO users (username, password) VALUES ('bob', 'x') RETURNING id`);
  const request = async (userId) => (await one.query(
    `INSERT INTO db_exports (user_id, username, db_name, status, ip) VALUES ($1, 'x', 'usernode', 'requested', '203.0.113.5') RETURNING id`,
    [userId])).rows[0].id;
  const row = async (id) => (await one.query('SELECT status, ticket_hash, error FROM db_exports WHERE id = $1', [id])).rows[0];

  // A ticket issued by one process is redeemed by another, by its admin, once.
  const first = await request(u.id);
  const { token } = await dbExport.issueTicket(one, { auditId: first });
  assert.notEqual((await row(first)).ticket_hash, token, 'only its hash is kept');
  assert.equal(await dbExport.consumeTicket(two, token, v.id), null, 'not another admin\'s');
  const ticket = await dbExport.consumeTicket(two, token, u.id);
  assert.deepEqual(ticket, { auditId: Number(first), userId: u.id, ip: '203.0.113.5', dbName: 'usernode' });
  assert.equal(await dbExport.consumeTicket(one, token, u.id), null, 'single use');

  // One dump at a time across processes.
  const claim = await dbExport.beginExport(two, first);
  assert.equal(claim.claimed, true);
  t.after(() => claim.end());
  assert.equal(await dbExport.isExportInProgress(one), true, 'seen from the other process');
  const second = await request(v.id);
  assert.deepEqual(await dbExport.beginExport(one, second), { claimed: false, reason: 'in_progress' });
  assert.equal((await row(second)).status, 'requested', 'still waiting for its download');

  // A boot leaves the live dump alone.
  assert.equal(await dbExport.settleAbandoned(one), 0);
  assert.equal((await row(first)).status, 'streaming');

  // Its process went away: once the heartbeat lapses, the next claim settles
  // it and takes the dump.
  claim.end();
  await one.query(`UPDATE db_exports SET heartbeat_at = NOW() - interval '10 minutes' WHERE id = $1`, [first]);
  assert.equal(await dbExport.isExportInProgress(one), false);
  const next = await dbExport.beginExport(one, second);
  assert.equal(next.claimed, true);
  next.end();
  assert.deepEqual(await row(first), { status: 'interrupted', ticket_hash: null, error: 'platform restarted while the export was in flight' });

  // A row closed out releases the claim; a claim of a row no longer
  // waiting is refused as gone.
  await one.query(`UPDATE db_exports SET status = 'completed', finished_at = NOW() WHERE id = $1`, [second]);
  assert.deepEqual(await dbExport.beginExport(one, second), { claimed: false, reason: 'gone' });
  assert.equal(await dbExport.isExportInProgress(one), false);

  // An older release's dump (no heartbeat) is live until its own timeout
  // could have ended it: no second dump beside it, and a boot leaves it.
  const older = await request(v.id);
  await one.query(`UPDATE db_exports SET status = 'streaming', started_at = NOW() - interval '5 minutes' WHERE id = $1`, [older]);
  const beside = await request(u.id);
  assert.deepEqual(await dbExport.beginExport(two, beside), { claimed: false, reason: 'in_progress' });
  assert.equal((await row(older)).status, 'streaming', 'left alone');
  await one.query(`UPDATE db_exports SET started_at = NOW() - interval '1 hour' WHERE id = $1`, [older]);
  assert.equal(await dbExport.isExportInProgress(one), false);
  await dbExport.settleAbandoned(one);
  assert.equal((await row(older)).status, 'interrupted', 'past its timeout');
  await one.query(`UPDATE db_exports SET status = 'completed', finished_at = NOW() WHERE id = $1`, [beside]);

  // A ticket that expired unused: refused, and its request settled by a boot.
  const third = await request(u.id);
  const late = await dbExport.issueTicket(one, { auditId: third });
  await one.query(`UPDATE db_exports SET ticket_expires_at = NOW() - interval '5 minutes' WHERE id = $1`, [third]);
  assert.equal(await dbExport.consumeTicket(two, late.token, u.id), null);
  assert.equal(await dbExport.settleAbandoned(two), 1);
  assert.deepEqual(await row(third), { status: 'interrupted', ticket_hash: null, error: 'the download was never started' });
});

// The export itself, with the real pg_dump: secrets are not in the file, the
// file restores with psql, and every listed column is one the rewrite's
// replacement fits (db-export-redaction.js).
test('the export leaves secret columns out and still restores', { timeout: 120000 }, async (t) => {
  const { execFileSync, spawnSync } = require('node:child_process');
  const zlib = require('node:zlib');
  const { Writable } = require('node:stream');
  const admin = new Pool({ connectionString: DSN, connectionTimeoutMillis: 2000 });
  try { await admin.query('SELECT 1'); } catch (err) {
    await admin.end();
    if (process.env.TEST_DATABASE_URL) throw err;
    t.skip('PostgreSQL unavailable; set TEST_DATABASE_URL to require this check'); return;
  }
  const dbName = 'db_export_' + crypto.randomBytes(6).toString('hex');
  const restored = dbName + '_r';
  await require('./lib/schema-db').create(admin, dbName);
  const url = new URL(DSN); url.pathname = '/' + dbName;
  const pool = new Pool({ connectionString: String(url), max: 2 });
  let copy = null;
  t.after(async () => {
    await pool.end();
    if (copy) await copy.end();
    await admin.query(`DROP DATABASE IF EXISTS ${restored}`);
    await admin.query(`DROP DATABASE ${dbName}`);
    await admin.end();
  });
  const { REDACTED_COLUMNS } = require('../src/services/db-export-redaction');

  // Every listed column is on an ordinary table, and what replaces it fits:
  // NULL where NULL is allowed, else a 25-character text no CHECK refuses.
  const { rows: columns } = await pool.query(
    `SELECT CASE WHEN n.nspname = 'public' THEN '' ELSE n.nspname || '.' END || c.relname || '.' || a.attname AS name,
            c.relkind, c.relispartition, a.attnotnull, format_type(a.atttypid, NULL) AS type, a.atttypmod,
            EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'c' AND a.attnum = ANY (k.conkey)) AS checked
       FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE a.attnum > 0 AND NOT a.attisdropped AND c.relkind IN ('r', 'p')`);
  const byName = new Map(columns.map((c) => [c.name, c]));
  for (const [name, mode] of Object.entries(REDACTED_COLUMNS)) {
    const c = byName.get(name);
    assert.ok(c, `${name} exists`);
    assert.ok(c.relkind === 'r' && !c.relispartition, `${name}: its rows are dumped under its own table's name`);
    if (mode === 'null') { assert.equal(c.attnotnull, false, `${name} may be NULL`); continue; }
    assert.ok(['text', 'character varying'].includes(c.type), `${name} is text`);
    assert.ok(c.atttypmod === -1 || c.atttypmod - 4 >= 25, `${name} holds 25 characters`);
    assert.equal(c.checked, false, `${name} has no CHECK the replacement could fail`);
  }

  const tools = spawnSync('pg_dump', ['--version']);
  const { rows: [{ server }] } = await pool.query(`SELECT current_setting('server_version_num')::int / 10000 AS server`);
  const client = Number((/(\d+)/.exec(String(tools.stdout || '')) || [])[1]);
  if (tools.error || !(client >= server) || spawnSync('psql', ['--version']).error) {
    t.diagnostic(`no pg_dump/psql for PostgreSQL ${server} here: the round trip is not run`); return;
  }

  // Secrets, each a string to look for. One row holds a tab, a newline and a
  // backslash before its secret, the bytes a careless split would trip on.
  const { rows: [u] } = await pool.query(
    `INSERT INTO users (username, password, bio, anthropic_key_enc, wallet_link_token)
     VALUES ('ada', 'SECRET-password-hash', E'a\\tb\\nc\\\\d', 'SECRET-anthropic', 'SECRET-wallet-link') RETURNING id`);
  await pool.query(`INSERT INTO users (username, password) VALUES ('bob', 'SECRET-password-two')`);
  await pool.query(`INSERT INTO sessions (token, user_id, expires_at) VALUES ('SECRET-session', $1, NOW() + interval '1 day')`, [u.id]);
  const { rows: [season] } = await pool.query(
    `INSERT INTO seasons (name, starts_at, ends_at) VALUES ('Sample season', NOW(), NOW() + interval '1 day') RETURNING id`);
  for (const n of [1, 2]) {
    await pool.query(
      `INSERT INTO onchain_accounts (amount, identity_uid, address, public_key, secret_key, tier, registration_code, season_id)
       VALUES (1, $1, $1, $1, $2, 'sample', $3, $4)`, [`sample-${n}`, `SECRET-key-${n}`, `SECRET-code-${n}`, season.id]);
  }
  const { rows: [app] } = await pool.query(
    `INSERT INTO apps (name, slug, db_password, llm_proxy_token) VALUES ('Sample', 'sample-export', 'SECRET-db', 'SECRET-proxy') RETURNING id`);
  await pool.query(`INSERT INTO app_secrets (app_id, key, value_enc, value_last4) VALUES ($1, 'API_KEY', 'SECRET-app-secret', 'cret')`, [app.id]);

  const dbExport = require('../src/services/db-export');
  const before = process.env.DATABASE_URL;
  process.env.DATABASE_URL = String(url);
  t.after(() => { if (before === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = before; });
  const chunks = [];
  const res = new Writable({ write(chunk, _enc, done) { chunks.push(chunk); done(); } });
  res.setHeader = () => {};
  const result = await dbExport.runExport({ dbName, res, filename: 'x.sql.gz' });
  assert.equal(result.status, 'completed', result.error || '');
  const sql = zlib.gunzipSync(Buffer.concat(chunks)).toString('utf8');
  assert.doesNotMatch(sql, /SECRET-/, 'no secret is in the file');
  assert.match(sql, /\tada\tredacted-[0-9a-f]{16}\t/);

  // It restores with nothing but psql, every constraint included.
  await admin.query(`CREATE DATABASE ${restored}`);
  const target = new URL(DSN); target.pathname = '/' + restored;
  // (A newer pg_dump writes one setting an older server does not know.)
  const replay = client > server ? sql.replace(/^SET transaction_timeout = 0;\n/m, '') : sql;
  // Statement by statement, as an admin would replay it: one transaction
  // for the whole schema would hold a lock per table on a server other
  // suites share. Its commits do not wait for the disk.
  execFileSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', String(target)], {
    input: replay, stdio: ['pipe', 'ignore', 'pipe'], maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, PGOPTIONS: '-c synchronous_commit=off' },
  });
  copy = new Pool({ connectionString: String(target), max: 1 });
  const read = async (q) => (await copy.query(q)).rows;
  assert.deepEqual(await read(`SELECT username, bio, password ~ '^redacted-[0-9a-f]{16}$' AS blank, anthropic_key_enc, wallet_link_token FROM users WHERE username IN ('ada', 'bob') ORDER BY username`), [
    { username: 'ada', bio: 'a\tb\nc\\d', blank: true, anthropic_key_enc: null, wallet_link_token: null },
    { username: 'bob', bio: null, blank: true, anthropic_key_enc: null, wallet_link_token: null },
  ]);
  assert.deepEqual(await read(`SELECT count(*)::int AS n, count(DISTINCT registration_code)::int AS codes, bool_and(secret_key LIKE 'redacted-%' AND registration_code LIKE 'redacted-%') AS blank FROM onchain_accounts`),
    [{ n: 2, codes: 2, blank: true }]);
  assert.deepEqual(await read(`SELECT token LIKE 'redacted-%' AS blank FROM sessions`), [{ blank: true }]);
  assert.deepEqual(await read(`SELECT db_password, llm_proxy_token FROM apps WHERE slug = 'sample-export'`), [{ db_password: null, llm_proxy_token: null }]);
  assert.deepEqual(await read(`SELECT value_enc LIKE 'redacted-%' AS blank, value_last4 FROM app_secrets`), [{ blank: true, value_last4: 'cret' }]);
});
