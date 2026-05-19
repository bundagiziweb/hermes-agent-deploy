/**
 * Example: Deploy a WhatsApp Bot with systemd and Monitoring
 *
 * This example shows how to deploy a WhatsApp bot with:
 * - systemd service for boot persistence
 * - PM2 for process management
 * - Log rotation
 * - Environment file management with backups
 *
 * Usage:
 *   node examples/whatsapp-bot.js
 */

import { createDeployer } from '../src/index.js';
import { generateService, install } from '../src/systemd.js';
import { rotateLogs, searchLogs } from '../src/logs.js';
import { readEnv, backupEnv, updateEnv } from '../src/env.js';

// ─── Configuration ──────────────────────────────────────────────────────────

const BOT_NAME = 'whatsapp-bot';
const SCRIPT = 'src/index.js';
const ENV_PATH = '.env';
const PORT = 3001;
const USER = 'ubuntu'; // System user to run as

async function main() {
  console.log('═══════════════════════════════════════════');
  console.log('  📱 WhatsApp Bot Deployment');
  console.log('═══════════════════════════════════════════\n');

  // ─── Step 1: Environment Management ───────────────────────────────────
  console.log('📋 Step 1: Environment Setup\n');

  // Backup current .env
  try {
    const backup = await backupEnv(ENV_PATH);
    console.log(`  Backed up: ${backup}`);
  } catch {
    console.log('  No existing .env to backup');
  }

  // Read and display current env
  const env = await readEnv(ENV_PATH);
  console.log(`  Loaded ${Object.keys(env).length} environment variables`);

  // Update a specific variable
  // await updateEnv(ENV_PATH, 'LOG_LEVEL', 'info');

  // ─── Step 2: Generate systemd Service ─────────────────────────────────
  console.log('\n📋 Step 2: Systemd Service\n');

  const unitContent = generateService({
    name: BOT_NAME,
    script: SCRIPT,
    envPath: ENV_PATH,
    cwd: process.cwd(),
    user: USER,
    description: 'WhatsApp AI Agent Bot',
    restartPolicy: 'always',
    restartSec: 5,
    maxRestarts: 10,
  });

  console.log('Generated systemd unit file:');
  console.log('─'.repeat(50));
  console.log(unitContent);
  console.log('─'.repeat(50));

  // Install the service (requires sudo)
  // await install(BOT_NAME, unitContent);
  // console.log('✅ Systemd service installed');

  // ─── Step 3: Deploy with PM2 ──────────────────────────────────────────
  console.log('\n📋 Step 3: Deploy\n');

  const deployer = createDeployer({
    name: BOT_NAME,
    script: SCRIPT,
    envPath: ENV_PATH,
    port: PORT,
    healthUrl: `http://localhost:${PORT}/health`,
    telegramToken: process.env.TELEGRAM_ALERT_BOT_TOKEN,
    telegramChatId: process.env.TELEGRAM_ALERT_CHAT_ID,
    user: USER,
  });

  // Start the bot
  try {
    await deployer.start();
    console.log('  ✅ Bot started');
  } catch (err) {
    console.error(`  ❌ Failed to start: ${err.message}`);
    process.exit(1);
  }

  // ─── Step 4: Health Check ─────────────────────────────────────────────
  console.log('\n📋 Step 4: Health Check\n');

  const health = await deployer.health();
  console.log(`  Status: ${health.ok ? '✅ Healthy' : '❌ Unhealthy'}`);
  if (health.latency) console.log(`  Latency: ${health.latency}ms`);

  // ─── Step 5: Log Management ───────────────────────────────────────────
  console.log('\n📋 Step 5: Log Management\n');

  // Rotate logs if too large (>5MB)
  const rotated = await rotateLogs(BOT_NAME, 5);
  if (rotated) {
    console.log('  🔄 Logs rotated');
  } else {
    console.log('  ✅ Logs within size limits');
  }

  // Search logs for errors
  const errors = await searchLogs(BOT_NAME, 'error|Error|ERROR');
  console.log(`  Found ${errors.length} error entries in logs`);

  // ─── Step 6: Start Monitoring ─────────────────────────────────────────
  console.log('\n📋 Step 6: Monitoring\n');

  const monitor = deployer.monitor(60); // Check every 60 seconds
  console.log('  📡 Monitoring active (check every 60s)');

  // ─── Graceful Shutdown ────────────────────────────────────────────────
  process.on('SIGINT', async () => {
    console.log('\n\n🛑 Shutting down...');
    monitor.stop();
    await deployer.stop();
    console.log('✅ Stopped gracefully');
    process.exit(0);
  });

  console.log('\n═══════════════════════════════════════════');
  console.log('  ✅ WhatsApp bot deployed and monitored!');
  console.log('  Press Ctrl+C to stop');
  console.log('═══════════════════════════════════════════\n');
}

main().catch(console.error);

/**
 * ─── Production Deployment Steps ────────────────────────────────────────────
 *
 * On a fresh Ubuntu VPS:
 *
 * 1. Install Node.js and PM2:
 *    curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
 *    sudo apt-get install -y nodejs
 *    sudo npm install -g pm2
 *
 * 2. Clone your WhatsApp bot project:
 *    git clone https://github.com/your/whatsapp-bot.git
 *    cd whatsapp-bot
 *    npm install
 *
 * 3. Configure environment:
 *    cp .env.example .env
 *    nano .env  # Add your WhatsApp credentials
 *
 * 4. Deploy:
 *    npx hermes-deploy start src/index.js --name whatsapp-bot --env .env --port 3001
 *
 * 5. Set up systemd (for boot persistence):
 *    sudo hermes-deploy systemd generate --name whatsapp-bot --user ubuntu \
 *      --output /etc/systemd/system/whatsapp-bot.service
 *    sudo systemctl daemon-reload
 *    sudo systemctl enable whatsapp-bot
 *
 * 6. Monitor:
 *    hermes-deploy monitor --interval 60 --telegram
 *
 * 7. Check status anytime:
 *    hermes-deploy status whatsapp-bot
 *    hermes-deploy logs whatsapp-bot --follow
 */
