/**
 * Health Check System
 *
 * Monitors AI agent health via HTTP endpoints, process status, and port checks.
 * Supports periodic monitoring with Telegram alert integration.
 *
 * ⚠️  PITFALLS:
 *   1. A process being "up" doesn't mean it's healthy. Always check
 *      both the process AND the health endpoint.
 *   2. Health checks should have a timeout — a hung process returns
 *      no response, which looks "up" but isn't.
 *   3. Port checks may give false positives if another process grabbed
 *      the port after your agent crashed.
 */

import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { sendAlert, formatHealthAlert, formatCrashAlert, formatRecoveryAlert } from './alert.js';
import { status as pm2Status } from './pm2.js';

const execAsync = promisify(exec);

/**
 * Check HTTP health endpoint.
 *
 * @param {string} url     - Health check URL
 * @param {number} [timeout=5000] - Timeout in milliseconds
 * @returns {Promise<{status: number|null, latency: number, ok: boolean, error: string|null}>}
 */
export async function check(url, timeout = 5000) {
  const start = Date.now();

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    const response = await fetch(url, {
      signal: controller.signal,
      method: 'GET',
      headers: { 'User-Agent': 'hermes-agent-deploy/1.0' },
    });

    clearTimeout(timer);
    const latency = Date.now() - start;

    return {
      status: response.status,
      latency,
      ok: response.ok,
      error: null,
    };
  } catch (err) {
    return {
      status: null,
      latency: Date.now() - start,
      ok: false,
      error: err.name === 'AbortError' ? 'Timeout' : err.message,
    };
  }
}

/**
 * Check if a process is running via PM2.
 *
 * @param {string} name - Process name
 * @returns {Promise<{running: boolean, pid: number|null, uptime: string|null, restarts: number}>}
 */
export async function checkProcess(name) {
  try {
    const info = await pm2Status(name);

    if (!info.found) {
      return { running: false, pid: null, uptime: null, restarts: 0 };
    }

    const isRunning = info.status === 'online';
    let uptime = null;

    if (info.uptime && isRunning) {
      const ms = Date.now() - new Date(info.uptime).getTime();
      const hours = Math.floor(ms / 3600000);
      const minutes = Math.floor((ms % 3600000) / 60000);
      uptime = `${hours}h ${minutes}m`;
    }

    return {
      running: isRunning,
      pid: info.pid || null,
      uptime,
      restarts: info.restarts || 0,
    };
  } catch {
    return { running: false, pid: null, uptime: null, restarts: 0 };
  }
}

/**
 * Check if a port is open and accepting connections.
 *
 * @param {number} port - Port number to check
 * @returns {Promise<boolean>}
 */
export async function checkPort(port) {
  try {
    // Use ss (modern) or fall back to netstat
    try {
      const { stdout } = await execAsync(`ss -tlnp sport = :${port} 2>/dev/null`);
      return stdout.includes(`:${port}`);
    } catch {
      const { stdout } = await execAsync(`netstat -tlnp 2>/dev/null | grep :${port}`);
      return stdout.trim().length > 0;
    }
  } catch {
    return false;
  }
}

/**
 * Start periodic health monitoring with optional Telegram alerts.
 *
 * @param {Object} config
 * @param {string} config.name           - Process name
 * @param {string} [config.healthUrl]    - Health endpoint URL
 * @param {number} config.interval       - Check interval in seconds
 * @param {string} [config.telegramToken]  - Telegram bot token
 * @param {string} [config.telegramChatId] - Telegram chat ID
 * @returns {Object} { stop() } — Call stop() to end monitoring
 */
export function startMonitoring(config) {
  const {
    name,
    healthUrl,
    interval = 60,
    telegramToken,
    telegramChatId,
  } = config;

  let timer = null;
  let consecutiveFailures = 0;
  let wasDown = false;
  let downSince = null;

  /**
   * Send a Telegram alert if credentials are configured.
   * @param {string} message
   */
  async function alert(message) {
    if (telegramToken && telegramChatId) {
      try {
        await sendAlert(telegramToken, telegramChatId, message);
      } catch (err) {
        console.error(`[Monitor] Failed to send alert: ${err.message}`);
      }
    }
  }

  /**
   * Run a single health check cycle.
   */
  async function runCheck() {
    const timestamp = new Date().toISOString();
    console.log(`[${timestamp}] [Monitor] Checking ${name}...`);

    // 1. Check process status
    const procInfo = await checkProcess(name);

    if (!procInfo.running) {
      consecutiveFailures++;
      console.log(`[${timestamp}] [Monitor] ❌ Process DOWN (failures: ${consecutiveFailures})`);

      if (!wasDown) {
        wasDown = true;
        downSince = Date.now();
        const msg = formatCrashAlert(name, 'Process not running');
        await alert(msg);
      }
      return;
    }

    // 2. Check health endpoint (if configured)
    if (healthUrl) {
      const healthInfo = await check(healthUrl);

      if (!healthInfo.ok) {
        consecutiveFailures++;
        console.log(
          `[${timestamp}] [Monitor] ❌ Health check failed: ${healthInfo.error || healthInfo.status} (failures: ${consecutiveFailures})`
        );

        if (consecutiveFailures >= 3) {
          const msg = formatHealthAlert(name, healthInfo.status, healthInfo);
          await alert(msg);
        }
        return;
      }

      console.log(
        `[${timestamp}] [Monitor] ✅ Health OK (${healthInfo.latency}ms)`
      );
    } else {
      console.log(`[${timestamp}] [Monitor] ✅ Process online (PID: ${procInfo.pid})`);
    }

    // 3. Recovery detection
    if (wasDown) {
      const downtimeMs = Date.now() - downSince;
      const downtimeMin = Math.round(downtimeMs / 60000);
      console.log(`[${timestamp}] [Monitor] 🎉 ${name} recovered after ${downtimeMin}min downtime`);

      const msg = formatRecoveryAlert(name, `${downtimeMin} minutes`);
      await alert(msg);

      wasDown = false;
      downSince = null;
    }

    consecutiveFailures = 0;
  }

  // Run immediately, then on interval
  runCheck();
  timer = setInterval(runCheck, interval * 1000);

  return {
    /**
     * Stop the monitoring loop.
     */
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
        console.log(`[Monitor] Stopped monitoring ${name}`);
      }
    },
  };
}
