/**
 * Log Management
 *
 * Read, stream, search, and rotate logs for PM2-managed AI agents.
 *
 * ⚠️  PITFALLS:
 *   1. PM2 log paths are at ~/.pm2/logs/<name>-out.log and
 *      ~/.pm2/logs/<name>-error.log. They are NOT in the project directory.
 *   2. PM2 log rotation requires `pm2-logrotate` module or external
 *      rotation. Logs grow indefinitely without rotation.
 *   3. When using systemd, logs go to journalctl, NOT PM2 log files.
 *      Use `journalctl -u <service-name>` instead.
 */

import { readFile, stat, writeFile, rename, access } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { exec, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);

/**
 * Resolve PM2 log file path.
 * @param {string} name  - Process name
 * @param {string} [type='out'] - Log type: 'out' or 'error'
 * @returns {string}
 */
function getLogPath(name, type = 'out') {
  const pm2Home = process.env.PM2_HOME || join(process.env.HOME, '.pm2');
  return join(pm2Home, 'logs', `${name}-${type}.log`);
}

/**
 * Get recent log output for a process.
 *
 * @param {string} name     - Process name
 * @param {number} [lines=50] - Number of lines to return
 * @param {string} [level='all'] - Log level filter: 'all', 'error', 'out'
 * @returns {Promise<string>}
 */
export async function getLogs(name, lines = 50, level = 'all') {
  try {
    const pm2Path = process.env.PM2_PATH || 'pm2';
    const { stdout } = await execAsync(
      `${pm2Path} logs ${name} --nostream --lines ${lines}`,
      { env: process.env }
    );
    return stdout;
  } catch {
    // Fallback: read log files directly
    const results = [];

    if (level === 'all' || level === 'out') {
      const outPath = getLogPath(name, 'out');
      if (existsSync(outPath)) {
        results.push(...await tailFile(outPath, lines));
      }
    }

    if (level === 'all' || level === 'error') {
      const errPath = getLogPath(name, 'error');
      if (existsSync(errPath)) {
        results.push(...await tailFile(errPath, lines));
      }
    }

    return results.join('\n');
  }
}

/**
 * Read last N lines of a file (tail equivalent).
 * @param {string} path
 * @param {number} lines
 * @returns {Promise<string[]>}
 */
async function tailFile(path, lines) {
  try {
    const content = await readFile(path, 'utf-8');
    const allLines = content.split('\n').filter(Boolean);
    return allLines.slice(-lines);
  } catch {
    return [];
  }
}

/**
 * Stream logs in real-time by tailing log files.
 *
 * @param {string} name     - Process name
 * @param {function} callback - Called with each new line
 * @returns {Object} { stop() }
 */
export function tailLogs(name, callback) {
  // Use PM2's log streaming via tail command
  const outPath = getLogPath(name, 'out');
  const errPath = getLogPath(name, 'error');

  let proc = null;

  try {
    // Tail both log files
    const files = [outPath, errPath].filter((f) => existsSync(f));

    if (files.length === 0) {
      callback(`No log files found for ${name}`);
      return { stop() {} };
    }

    // Use Node's child_process to tail files
    proc = spawn('tail', ['-f', '-n', '0', ...files]);

    proc.stdout.on('data', (data) => {
      const lines = data.toString().split('\n').filter(Boolean);
      for (const line of lines) {
        callback(line);
      }
    });

    proc.stderr.on('data', (data) => {
      callback(`[stderr] ${data.toString().trim()}`);
    });
  } catch (err) {
    callback(`Error tailing logs: ${err.message}`);
  }

  return {
    stop() {
      if (proc) {
        proc.kill('SIGTERM');
        proc = null;
      }
    },
  };
}

/**
 * Rotate logs when they exceed the maximum size.
 *
 * @param {string} name       - Process name
 * @param {number} [maxSize=10] - Max size in MB before rotation
 * @returns {Promise<boolean>} true if rotation happened
 */
export async function rotateLogs(name, maxSize = 10) {
  const maxBytes = maxSize * 1024 * 1024;
  let rotated = false;

  for (const type of ['out', 'error']) {
    const logPath = getLogPath(name, type);

    if (!existsSync(logPath)) continue;

    try {
      const info = await stat(logPath);

      if (info.size > maxBytes) {
        const timestamp = new Date()
          .toISOString()
          .replace(/[:.]/g, '-')
          .slice(0, 19);

        const rotatedPath = `${logPath}.${timestamp}`;

        // Rename current log
        await rename(logPath, rotatedPath);

        // Create empty log file
        await writeFile(logPath, '', 'utf-8');

        console.log(`[Logs] Rotated ${logPath} (${(info.size / 1024 / 1024).toFixed(1)}MB) → ${rotatedPath}`);
        rotated = true;
      }
    } catch (err) {
      console.error(`[Logs] Error checking ${logPath}: ${err.message}`);
    }
  }

  return rotated;
}

/**
 * Search through log files for a pattern.
 *
 * @param {string} name    - Process name
 * @param {string} pattern - Search pattern (regex or string)
 * @returns {Promise<string[]>} Matching lines
 */
export async function searchLogs(name, pattern) {
  const results = [];

  for (const type of ['out', 'error']) {
    const logPath = getLogPath(name, type);

    if (!existsSync(logPath)) continue;

    try {
      const content = await readFile(logPath, 'utf-8');
      const lines = content.split('\n');
      const regex = new RegExp(pattern, 'i');

      for (const line of lines) {
        if (regex.test(line)) {
          results.push(`[${type}] ${line}`);
        }
      }
    } catch {
      // File may be locked or inaccessible
    }
  }

  return results;
}
