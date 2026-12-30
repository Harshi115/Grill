import { readFile } from "node:fs/promises";
import pg from "pg";
const { DATABASE_URL } = process.env;
if (!DATABASE_URL) {
  console.error("Set DATABASE_URL in .env.local or your environment.");
  process.exit(1);
}
const client = new pg.Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 10000 });
try {
  await client.connect();
  await client.query(await readFile(new URL("../schema.sql", import.meta.url), "utf8"));
  console.log("Grill database schema is ready.");
} catch (error) {
  console.error("Database initialization failed:", error.message);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
