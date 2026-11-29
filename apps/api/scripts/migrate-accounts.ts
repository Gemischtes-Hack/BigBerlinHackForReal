import { readFile } from 'node:fs/promises';
import type { ProfileDocument } from '@wander/supplies';
import { normalizeEmail, type User } from '../src/auth/users.ts';
import { connectPostgres, transaction } from '../src/persistence/postgres.ts';

const [usersPath, profilesPath] = process.argv.slice(2);
const databaseUrl = process.env['DATABASE_URL'];
if (!usersPath || !profilesPath || !databaseUrl) throw new Error('Set DATABASE_URL and pass the paths to users.json and profiles.json.');
const users = JSON.parse(await readFile(usersPath, 'utf8')) as User[];
const profiles = JSON.parse(await readFile(profilesPath, 'utf8')) as Record<string, ProfileDocument>;
const ids = new Set(users.map(({ id }) => id));
if (ids.size !== users.length || Object.keys(profiles).some((id) => !ids.has(id))) throw new Error('Account IDs do not match profile IDs.');

const pool = await connectPostgres(databaseUrl);
try {
  await transaction(pool, async (client) => {
    for (const user of users) {
      const email = normalizeEmail(user.email);
      if (!user.id || !email || !user.phone || !user.passwordHash) throw new Error('Incomplete user record');
      await client.query('INSERT INTO wander_accounts (id, email, document) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING', [user.id, email, { ...user, email }]);
      const { rowCount } = await client.query('SELECT 1 FROM wander_accounts WHERE id = $1 AND email = $2', [user.id, email]);
      if (rowCount !== 1) throw new Error('Account identity conflict. Migration rolled back.');
    }
    for (const [id, doc] of Object.entries(profiles)) {
      if (!doc.profile || !Array.isArray(doc.gear)) throw new Error('Invalid profile document');
      await client.query('INSERT INTO wander_profiles (account_id, document) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, doc]);
    }
  });
  console.log(`Verified identity mapping for ${users.length} accounts and ${Object.keys(profiles).length} profiles. Existing database records were retained.`);
} finally {
  await pool.end();
}
