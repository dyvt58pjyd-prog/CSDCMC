import '../services/loadEnv.ts';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function getNormalizedNeonUrl(): string | null {
  const raw = process.env['DATABASE_URL']?.trim();
  if (!raw) return null;
  return raw.replace('sslmode=require', 'sslmode=verify-full');
}

export const createPool = () => {
  if (!global._postgresPool) {
    const isServerless = Boolean(process.env['VERCEL']);
    const poolSize = isServerless ? 3 : 10;
    const connectionString = getNormalizedNeonUrl();
    if (connectionString) {
      global._postgresPool = new Pool({
        connectionString,
        max: poolSize,
        idleTimeoutMillis: 10000,
        connectionTimeoutMillis: 15000,
      });
    } else {
      global._postgresPool = new Pool({
        host: process.env['SQL_HOST'],
        user: process.env['SQL_USER'],
        password: process.env['SQL_PASSWORD'],
        database: process.env['SQL_DB_NAME'],
        max: poolSize,
        idleTimeoutMillis: 10000,
        connectionTimeoutMillis: 15000,
      });
    }

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
