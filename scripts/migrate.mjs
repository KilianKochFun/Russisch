// Spielt eine Migration aus supabase/migrations/ gegen die Datenbank ein —
// in EINER Transaktion: Geht etwas schief, wird nichts übernommen.
//
// Die Verbindung steht in .env als SUPABASE_DB_URL. Dieses Skript gibt weder
// die URL noch das Passwort aus, auch nicht im Fehlerfall. Das Passwort ist in
// .env nicht prozentkodiert und enthält Sonderzeichen; deshalb wird die URL
// von rechts zerlegt statt mit einem URL-Parser.
//
// Aufruf: node scripts/migrate.mjs supabase/migrations/20261210120000_lernstand.sql

import { readFileSync } from 'node:fs';
import pg from 'pg';

const WURZEL = new URL('..', import.meta.url);

function dbUrl() {
  const text = readFileSync(new URL('.env', WURZEL), 'utf8');
  for (const zeile of text.split('\n')) {
    if (zeile.startsWith('SUPABASE_DB_URL=')) return zeile.slice('SUPABASE_DB_URL='.length).trim().replace(/^["']|["']$/g, '');
  }
  throw new Error('SUPABASE_DB_URL steht nicht in .env');
}

function zerlege(url) {
  const rest = url.includes('://') ? url.split('://')[1] : url;
  const at = rest.lastIndexOf('@');
  const creds = rest.slice(0, at), hostteil = rest.slice(at + 1);
  const doppel = creds.indexOf(':');
  const [hostport, datenbank = 'postgres'] = hostteil.split('/');
  const [host, port = '5432'] = hostport.split(':');
  return {
    user: decodeURIComponent(creds.slice(0, doppel)),
    password: decodeURIComponent(creds.slice(doppel + 1)),
    host, port: Number(port), database: datenbank.split('?')[0] || 'postgres',
    ssl: { rejectUnauthorized: false },
  };
}

const datei = process.argv[2];
if (!datei) { console.error('Aufruf: node scripts/migrate.mjs <datei.sql>'); process.exit(1); }
const sql = readFileSync(datei, 'utf8');

let verbindung;
try { verbindung = zerlege(dbUrl()); } catch (e) { console.error('Verbindungsdaten unlesbar:', e.message.replace(/postgres(ql)?:\/\/\S+/g, '[URL]')); process.exit(1); }

// Die Direktverbindung db.<ref>.supabase.co ist nur über IPv6 erreichbar. Ohne
// IPv6 geht es über den Pooler (Session-Modus, Port 5432), Benutzer postgres.<ref>.
const ref = verbindung.host.match(/^db\.([a-z0-9]+)\.supabase\.co$/)?.[1];
const versuche = [verbindung];
if (ref) for (const p of ['aws-0-eu-central-1', 'aws-1-eu-central-1']) {
  versuche.push({ ...verbindung, host: `${p}.pooler.supabase.com`, port: 5432, user: `postgres.${ref}` });
}

let client;
for (const v of versuche) {
  const c = new pg.Client({ ...v, connectionTimeoutMillis: 10000 });
  try { await c.connect(); client = c; break; }
  catch (e) { console.warn(`Keine Verbindung über ${v.host}: ${String(e.message).split('\n')[0].replace(/postgres(ql)?:\/\/\S+/g, '[URL]')}`); }
}
if (!client) { console.error('Keine Verbindung zur Datenbank.'); process.exit(1); }

try {
  await client.query('begin');
  await client.query(sql);
  await client.query('commit');
  console.log('Migration eingespielt:', datei);
} catch (e) {
  await client.query('rollback').catch(() => {});
  // Fehlermeldungen von Postgres enthalten keine Zugangsdaten; sicherheitshalber trotzdem filtern.
  console.error('Fehler, nichts übernommen:', String(e.message).replace(/postgres(ql)?:\/\/\S+/g, '[URL]'));
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
