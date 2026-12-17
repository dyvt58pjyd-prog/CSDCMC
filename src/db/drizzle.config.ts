import '../services/loadEnv.ts';
import { defineConfig } from 'drizzle-kit';

const unpooled = process.env['DATABASE_URL_UNPOOLED']?.trim();
const pooled = process.env['DATABASE_URL']?.trim();
const connectionString = unpooled || pooled;

if (!connectionString) {
  throw new Error('DATABASE_URL_UNPOOLED or DATABASE_URL must be set for Drizzle migrations.');
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: {
    url: connectionString,
  },
  verbose: true,
});
