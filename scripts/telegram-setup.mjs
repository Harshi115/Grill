const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret } = process.env;
const site = process.argv[2]?.replace(/\/$/, "");
if (!token || !secret || !site?.startsWith("https://")) {
  console.error("Set TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET in .env.local, then run: npm run telegram:setup -- https://your-site");
  process.exit(1);
}
const response = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ url: `${site}/api/telegram`, secret_token: secret, allowed_updates: ["message"] })
});
console.log((await response.json()).description);
