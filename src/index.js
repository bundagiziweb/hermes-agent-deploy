/**
 * hermes-agent-deploy — Main Module
 *
 * Unified deployer interface that orchestrates PM2, systemd, health checks,
 * and Telegram alerts for AI agent deployments.
 *
 * Usage:
 *   import { createDeployer } from 'hermes-agent-deploy';
 *
 *   const deployer = createDeployer({
 *     name: 'my-bot',
 *     script: 'bot.js',
 *     envPath: '.env',
 *     port: 3000,
 *     healthUrl: 'http://localhost:3000/health',
 *     telegramToken: process.env.TELEGRAM_BOT_TOKEN,
 *     telegramChatId: process.env.TELEGRAM_CHAT_ID,
 *   });
 *
 *   await deployer.setup();    // One-time: PM2 startup, systemd
 *   await deployer.start();    // Deploy agent
 *   await deployer.health();   // Check health
 *   await deployer.status();   // Full status
 */

import { start, stop, restart, status, logs, list, save, startup } from './pm2.js';
import { check, checkProcess, checkPort, startMonitoring } from './health.js';
import { generateService, install, uninstall } from './systemd.js';
import { sendAlert, formatHealthAlert, formatCrashAlert, formatRecoveryAlert } from './alert.js';
import { readEnv, writeEnv, updateEnv, backupEnv } from './env.js';
import { getLogs, tailLogs, rotateLogs, searchLogs } from './logs.js';

/**
 * Create a deployer instance bound to a specific agent configuration.
 *
 * @param {Object} config
 * @param {string} config.name        - Process name (default: 'hermes-agent')
 * @param {string} config.script      - Entry script path (e.g. 'bot.js')
 * @param {string} [config.envPath]   - Path to .env file
 * @param {number} [config.port]      - Port the agent listens on
 * @param {string} [config.healthUrl] - Health check endpoint URL
 * @param {string} [config.telegramToken]  - Bot token for sending alerts
 * @param {string} [config.telegramChatId] - Chat ID to send alerts to
 * @param {string} [config.user]      - System user for systemd service
 * @param {string} [config.cwd]       - Working directory (default: process.cwd())
 * @returns {Object} Deployer API
 */
export function createDeployer(config = {}) {
  const cfg = {
    name: config.name || 'hermes-agent',
    script: config.script || 'index.js',
    envPath: config.envPath || '.env',
    port: config.port || null,
    healthUrl: config.healthUrl || null,
    telegramToken: config.telegramToken || null,
    telegramChatId: config.telegramChatId || null,
    user: config.user || 'root',
    cwd: config.cwd || process.cwd(),
  };

  /**
   * Send a Telegram alert if credentials are configured.
   * @param {string} message
   */
  async function alert(message) {
    if (cfg.telegramToken && cfg.telegramChatId) {
      await sendAlert(cfg.telegramToken, cfg.telegramChatId, message);
    }
  }

  return {
    /**
     * Deploy and start the agent with PM2.
     * Loads .env, starts process, saves PM2 state.
     * @returns {Promise<Object>} PM2 start result
     */
    async start() {
      console.log(`🚀 Starting ${cfg.name}...`);

      // Backup .env before deployment
      try {
        await backupEnv(cfg.envPath);
        console.log(`📋 Backed up ${cfg.envPath}`);
      } catch {
        // .env may not exist yet — that's fine
      }

      const envVars = await readEnv(cfg.envPath);
      const result = await start(cfg.name, cfg.script, envVars);

      // Save PM2 process list for crash recovery
      await save();

      console.log(`✅ ${cfg.name} started (PID: ${result.pid || 'managed by PM2'})`);
      return result;
    },

    /**
     * Stop the running agent.
     * @returns {Promise<Object>}
     */
    async stop() {
      console.log(`⏹️  Stopping ${cfg.name}...`);
      const result = await stop(cfg.name);
      console.log(`✅ ${cfg.name} stopped`);
      return result;
    },

    /**
     * Restart the agent. Uses PM2 restart (NOT delete+start).
     *
     * ⚠️  PITFALL: Using `pm2 delete && pm2 start` kills the process
     *     and loses the PID, causing a gap where the bot is down.
     *     Always use `pm2 restart` for zero-downtime restarts.
     *
     * @returns {Promise<Object>}
     */
    async restart() {
      console.log(`🔄 Restarting ${cfg.name}...`);

      // Re-read .env in case it changed
      const envVars = await readEnv(cfg.envPath);
      const result = await restart(cfg.name, envVars);

      console.log(`✅ ${cfg.name} restarted`);
      return result;
    },

    /**
     * Get full status: PM2 process info + health check.
     * @returns {Promise<Object>}
     */
    async status() {
      const [pm2Status, processInfo] = await Promise.all([
        status(cfg.name),
        checkProcess(cfg.name),
      ]);

      let healthResult = null;
      if (cfg.healthUrl) {
        healthResult = await check(cfg.healthUrl);
      }

      let portCheck = null;
      if (cfg.port) {
        portCheck = await checkPort(cfg.port);
      }

      const result = {
        name: cfg.name,
        pm2: pm2Status,
        process: processInfo,
        health: healthResult,
        port: portCheck,
      };

      // Print summary
      const running = processInfo?.running ?? false;
      const healthOk = healthResult?.ok ?? 'N/A';
      console.log(`\n📊 ${cfg.name} Status:`);
      console.log(`   Running:  ${running ? '✅' : '❌'}`);
      if (processInfo?.pid) console.log(`   PID:      ${processInfo.pid}`);
      if (processInfo?.uptime) console.log(`   Uptime:   ${processInfo.uptime}`);
      if (processInfo?.restarts !== undefined) console.log(`   Restarts: ${processInfo.restarts}`);
      console.log(`   Health:   ${healthOk === 'N/A' ? 'Not configured' : healthOk ? '✅' : '❌'}`);
      if (portCheck !== null) console.log(`   Port ${cfg.port}: ${portCheck ? '✅ Open' : '❌ Closed'}`);
      console.log('');

      return result;
    },

    /**
     * View recent logs.
     * @param {number} [lines=50]
     * @returns {Promise<string>}
     */
    async logs(lines = 50) {
      return getLogs(cfg.name, lines);
    },

    /**
     * Run a health check against the configured URL.
     * @returns {Promise<Object>}
     */
    async health() {
      if (!cfg.healthUrl) {
        console.log('⚠️  No healthUrl configured. Skipping HTTP health check.');
        const processInfo = await checkProcess(cfg.name);
        console.log(`   Process: ${processInfo.running ? '✅ Running' : '❌ Down'}`);
        return processInfo;
      }

      const result = await check(cfg.healthUrl);
      console.log(`\n🏥 Health Check for ${cfg.name}:`);
      console.log(`   Status:  ${result.status}`);
      console.log(`   Latency: ${result.latency}ms`);
      console.log(`   OK:      ${result.ok ? '✅' : '❌'}`);
      console.log('');

      if (!result.ok) {
        await alert(formatHealthAlert(cfg.name, result.status, result));
      }

      return result;
    },

    /**
     * One-time setup: configure PM2 startup and optionally install systemd service.
     * @returns {Promise<void>}
     */
    async setup() {
      console.log(`⚙️  Running setup for ${cfg.name}...`);

      // Configure PM2 to auto-start on system reboot
      await startup();
      console.log('✅ PM2 startup configured');

      // Generate and install systemd service
      const unitContent = generateService({
        name: cfg.name,
        script: cfg.script,
        envPath: cfg.envPath,
        cwd: cfg.cwd,
        user: cfg.user,
      });

      await install(cfg.name, unitContent);
      console.log(`✅ Systemd service installed: ${cfg.name}.service`);

      console.log('\n📋 Setup complete! Your agent will auto-start on boot.');
      console.log('   Save PM2 process list:  pm2 save');
      console.log('   Enable service:         systemctl enable ' + cfg.name);
    },

    /**
     * Start continuous monitoring with periodic health checks.
     * @param {number} [interval=60] - Check interval in seconds
     * @returns {Object} { stop() } - Call stop() to end monitoring
     */
    monitor(interval = 60) {
      console.log(`📡 Monitoring ${cfg.name} every ${interval}s...`);

      return startMonitoring({
        name: cfg.name,
        healthUrl: cfg.healthUrl,
        interval,
        telegramToken: cfg.telegramToken,
        telegramChatId: cfg.telegramChatId,
      });
    },

    // Expose sub-modules for advanced usage
    pm2: { start, stop, restart, status, logs, list, save, startup },
    systemd: { generateService, install, uninstall },
    health: { check, checkProcess, checkPort, startMonitoring },
    alert: { sendAlert, formatHealthAlert, formatCrashAlert, formatRecoveryAlert },
    env: { readEnv, writeEnv, updateEnv, backupEnv },
    logManager: { getLogs, tailLogs, rotateLogs, searchLogs },
  };
}

// Re-export all modules for direct usage
export { start, stop, restart, status, logs, list, save, startup } from './pm2.js';
export { check, checkProcess, checkPort, startMonitoring } from './health.js';
export { generateService, install, uninstall } from './systemd.js';
export { sendAlert, formatHealthAlert, formatCrashAlert, formatRecoveryAlert } from './alert.js';
export { readEnv, writeEnv, updateEnv, backupEnv, diffEnv } from './env.js';
export { getLogs, tailLogs, rotateLogs, searchLogs } from './logs.js';
