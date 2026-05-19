/**
 * Example: Deploy a Telegram Bot with Health Checks and Alerts
 *
 * This example shows how to deploy a Telegram bot with:
 * - PM2 process management
 * - Health check monitoring
 * - Telegram crash/recovery alerts
 * - Environment file management
 *
 * Usage:
 *   node examples/telegram-bot.js
 */

import { createDeployer } from '../src/index.js';

// ─── Configuration ──────────────────────────────────────────────────────────
const config = {
  // Process name in PM2
  name: 'telegram-bot',

  // Entry script for the bot
  script: 'bot.js',

  // Path to .env file containing TELEGRAM_BOT_TOKEN, etc.
  envPath: '.env',

  // Port the bot's health endpoint listens on (if any)
  port: 3000,

  // Health check URL — your bot should expose this endpoint
  healthUrl: 'http://localhost:3000/health',

  // Telegram credentials for ALERT notifications (not the bot itself)
  // This is where crash/recovery alerts get sent
  telegramToken: process.env.TELEGRAM_ALERT_BOT_TOKEN,
  telegramChatId: process.env.TELEGRAM_ALERT_CHAT_ID,
};

// ─── Deploy ─────────────────────────────────────────────────────────────────

const deployer = createDeployer(config);

async function deploy() {
  console.log('═══════════════════════════════════════════');
  console.log('  🤖 Telegram Bot Deployment');
  console.log('═══════════════════════════════════════════\n');

  // Step 1: Setup (run once)
  // Configures PM2 startup and systemd service
  // await deployer.setup();

  // Step 2: Start the bot
  try {
    await deployer.start();
  } catch (err) {
    console.error(`Failed to start: ${err.message}`);
    process.exit(1);
  }

  // Step 3: Verify health
  const health = await deployer.health();
  if (!health.ok && health.ok !== undefined) {
    console.warn('⚠️  Health check failed — bot may still be starting up');
  }

  // Step 4: Start monitoring (runs in background)
  const monitor = deployer.monitor(30); // Check every 30 seconds

  // Handle graceful shutdown
  process.on('SIGINT', async () => {
    console.log('\n🛑 Shutting down...');
    monitor.stop();
    await deployer.stop();
    process.exit(0);
  });

  console.log('\n✅ Telegram bot deployed and monitored!');
  console.log('   Press Ctrl+C to stop\n');
}

deploy().catch(console.error);

/**
 * ─── How this works in production ───────────────────────────────────────────
 *
 * On your VPS, you would:
 *
 * 1. Install hermes-deploy globally:
 *    npm install -g hermes-agent-deploy
 *
 * 2. Set environment variables:
 *    export TELEGRAM_BOT_TOKEN="123456:ABC..."
 *    export TELEGRAM_ALERT_CHAT_ID="-1001234567890"
 *
 * 3. Deploy your bot:
 *    hermes-deploy start bot.js --name telegram-bot --env .env --port 3000
 *
 * 4. Monitor it:
 *    hermes-deploy monitor --interval 30 --telegram
 *
 * 5. Check status:
 *    hermes-deploy status telegram-bot
 *
 * 6. View logs:
 *    hermes-deploy logs telegram-bot --lines 100 --follow
 */
