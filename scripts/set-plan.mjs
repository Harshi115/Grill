import pg from "pg";
const [email, plan] = process.argv.slice(2);
if (!email || !["free", "pro"].includes(plan)) { console.error("Run: npm run plan -- person@example.com pro"); process.exit(1); }
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const { rowCount } = await client.query("UPDATE accounts SET plan=$2 WHERE email=$1", [email.toLowerCase(), plan]);
console.log(rowCount ? `${email} is now on the ${plan} plan.` : "No account with that email.");
await client.end();
