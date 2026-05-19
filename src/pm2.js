/**
 * PM2 Lifecycle Management
 *
 * Manages AI agent processes through PM2. Handles start, stop, restart,
 * status, logs, and process persistence.
 *
 * ⚠️  CRITICAL PITFALLS:
 *   1. NEVER use `pm2 delete` + `pm2 start` — use `pm2 restart` instead.
 *      delete+start creates a new PID, loses env state, and causes a downtime gap.
 *   2. ALWAYS use absolute path to pm2 — cron jobs and systemd don't load
 *      the same PATH as your interactive shell. Use `which pm2` to find it.
 *   3. PM2 does NOT re-read .env files on `pm2 restart`. You must pass
 *      environment variables explicitly or use --update-env flag.
 *   4. After `pm2 save`, run `pm2 startup` to survive reboots.
 *      save alone is NOT enough — startup creates the init script.
 */

import { exec } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);

/**
 * Find the absolute path to pm2 binary.
 * Falls back to common locations if `which` fails.
 * @returns {Promise<string>}
 */
async function findPm2() {
  try {
    const { stdout } = await execAsync('which pm2');
    return stdout.trim();
  } catch {
    // Common fallback locations
    const fallbacks = [
      '/usr/local/bin/pm2',
      '/usr/bin/pm2',
      `${process.env.HOME}/.npm-global/bin/pm2`,
      `${process.env.HOME}/.local/share/pnpm/pm2`,
    ];
    for (const path of fallbacks) {
      try {
        await execAsync(`test -x ${path}`);
        return path;
      } catch {
        continue;
      }
    }
    throw new Error(
      'PM2 not found. Install it: npm install -g pm2\n' +
      'If already installed, ensure it is in PATH or set PM2_PATH env var.'
    );
  }
}

/**
 * Execute a pm2 command with proper error handling.
 * @param {string} args - PM2 subcommand and arguments
 * @returns {Promise<{stdout: string, stderr: string}>}
 */
async function pm2Exec(args) {
  const pm2Path = process.env.PM2_PATH || await findPm2();
  try {
    return await execAsync(`${pm2Path} ${args}`, {
      env: { ...process.env, PM2_HOME: process.env.PM2_HOME || `${process.env.HOME}/.pm2` },
    });
  } catch (err) {
    // PM2 sometimes exits non-zero but still produces useful output
    if (err.stdout && !err.stderr?.includes('not found')) {
      return { stdout: err.stdout, stderr: err.stderr || '' };
    }
    throw new Error(`PM2 command failed: ${err.message}`);
  }
}

/**
 * Start an agent process with PM2.
 *
 * @param {string} name   - Process name for PM2
 * @param {string} script - Entry script (e.g. 'bot.js')
 * @param {Object} [env]  - Environment variables to inject
 * @returns {Promise<Object>}
 */
export async function start(name, script, env = {}) {
  // Build environment string for --env flag
  // ⚠️ PM2 does NOT read .env files — we must pass vars explicitly
  const envArgs = Object.entries(env)
    .map(([key, val]) => `${key}="${val}"`)
    .join(',');

  const cmd = [
    `start ${script}`,
    `--name "${name}"`,
    `--max-restarts 10`,              // Auto-restart on crash
    `--restart-delay 3000`,           // Wait 3s between restarts
    `--exp-backoff-restart-delay 100`, // Exponential backoff
    `--time`,                         // Add timestamps to logs
    `--merge-logs`,                   // Merge error/out logs
    envArgs ? `--env "${envArgs}"` : '',
  ].filter(Boolean).join(' ');

  const { stdout } = await pm2Exec(cmd);
  return { name, output: stdout };
}

/**
 * Stop a running agent process.
 * @param {string} name - Process name
 * @returns {Promise<Object>}
 */
export async function stop(name) {
  const { stdout } = await pm2Exec(`stop "${name}"`);
  return { name, output: stdout };
}

/**
 * Restart an agent process. Uses PM2 restart, NOT delete+start.
 *
 * ⚠️  CRITICAL: Do NOT do `pm2 delete <name> && pm2 start <script>`.
 *     This:
 *     - Kills the process and creates a NEW one (gap in uptime)
 *     - Loses accumulated restart count
 *     - May not preserve the same PM2 instance metadata
 *     - Can break log rotation and monitoring
 *
 *     ALWAYS use: `pm2 restart <name>`
 *
 * @param {string} name   - Process name
 * @param {Object} [env]  - Updated environment variables
 * @returns {Promise<Object>}
 */
export async function restart(name, env = {}) {
  // If env vars provided, update them before restart
  // --update-env forces PM2 to re-read the current process.env
  const envArgs = Object.entries(env)
    .map(([key, val]) => `${key}="${val}"`)
    .join(',');

  let cmd = `restart "${name}"`;
  if (envArgs) {
    cmd += ` --update-env`;
  }

  const { stdout } = await pm2Exec(cmd);
  return { name, output: stdout };
}

/**
 * Get detailed status of a process in JSON format.
 * @param {string} name - Process name
 * @returns {Promise<Object>}
 */
export async function status(name) {
  try {
    const { stdout } = await pm2Exec(`jlist`);
    const processes = JSON.parse(stdout);
    const proc = processes.find(
      (p) => p.name === name || p.pm2_env?.name === name
    );

    if (!proc) {
      return { found: false, name };
    }

    return {
      found: true,
      name: proc.name,
      pid: proc.pid,
      status: proc.pm2_env?.status,
      pmId: proc.pm_id,
      restarts: proc.pm2_env?.restart_time || 0,
      uptime: proc.pm2_env?.pm_uptime
        ? new Date(proc.pm2_env.pm_uptime).toISOString()
        : null,
      memory: proc.monit?.memory || 0,
      cpu: proc.monit?.cpu || 0,
    };
  } catch {
    return { found: false, name, error: 'Failed to get PM2 status' };
  }
}

/**
 * Get recent logs for a process.
 * @param {string} name     - Process name
 * @param {number} [lines=50] - Number of lines
 * @param {boolean} [follow=false] - Stream logs continuously
 * @returns {Promise<string>}
 */
export async function logs(name, lines = 50, follow = false) {
  const cmd = `logs "${name}" --nostream --lines ${lines}`;
  // Note: follow mode is handled by the logs module instead
  const { stdout } = await pm2Exec(cmd);
  return stdout;
}

/**
 * List all PM2-managed processes.
 * @returns {Promise<Array>}
 */
export async function list() {
  try {
    const { stdout } = await pm2Exec('jlist');
    return JSON.parse(stdout).map((p) => ({
      name: p.name,
      pid: p.pid,
      status: p.pm2_env?.status,
      restarts: p.pm2_env?.restart_time || 0,
      memory: p.monit?.memory || 0,
      cpu: p.monit?.cpu || 0,
    }));
  } catch {
    return [];
  }
}

/**
 * Save current process list for resurrection on reboot.
 *
 * MUST be called after start/restart for crash recovery to work.
 * @returns {Promise<void>}
 */
export async function save() {
  await pm2Exec('save');
}

/**
 * Configure PM2 to start on system boot (generates init script).
 *
 * ⚠️  save() alone does NOT survive reboot. You need startup() too.
 * ⚠️  startup() requires root or sudo privileges.
 * @returns {Promise<void>}
 */
export async function startup() {
  try {
    const { stdout } = await pm2Exec('startup');
    console.log('PM2 startup output:', stdout);
  } catch (err) {
    // startup often needs the user to run a generated command
    console.warn('PM2 startup may need manual step:', err.message);
  }
}
