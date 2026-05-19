/**
 * Systemd Service Management
 *
 * Generates, installs, and manages systemd unit files for AI agent processes.
 * Provides proper auto-restart, environment file loading, and logging.
 *
 * ⚠️  PITFALLS:
 *   1. systemd does NOT inherit your shell's PATH. Use absolute paths
 *      for node, pm2, and any binary the service calls.
 *   2. console.log output goes to stdout — systemd captures it in journald,
 *      but ONLY if StandardOutput=journal (or inherit) is set.
 *   3. EnvironmentFile format is NOT the same as .env. It uses KEY=VALUE
 *      without quotes around values unless they contain spaces.
 *   4. The service user must have access to the working directory,
 *      node_modules, and any files the script reads/writes.
 */

import { writeFile, unlink, access } from 'node:fs/promises';
import { join } from 'node:path';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);

/**
 * Generate a systemd unit file string.
 *
 * @param {Object} config
 * @param {string} config.name        - Service name
 * @param {string} config.script      - Entry script path (relative to cwd)
 * @param {string} [config.envPath]   - Path to .env file
 * @param {string} [config.cwd]       - Working directory (default: process.cwd())
 * @param {string} [config.user]      - System user (default: 'root')
 * @param {string} [config.nodePath]  - Absolute path to node binary
 * @param {string} [config.description] - Service description
 * @param {string} [config.restartPolicy] - Restart policy (default: 'always')
 * @param {number} [config.restartSec] - Seconds between restarts (default: 5)
 * @param {number} [config.maxRestarts] - Max restart attempts (default: 10)
 * @param {string} [config.logOutput]  - Log output type (default: 'journal')
 * @returns {string} Systemd unit file content
 */
export function generateService(config) {
  const {
    name,
    script,
    envPath,
    cwd = process.cwd(),
    user = 'root',
    nodePath,
    description = `Hermes AI Agent: ${name}`,
    restartPolicy = 'always',
    restartSec = 5,
    maxRestarts = 10,
    logOutput = 'journal',
  } = config;

  // Resolve absolute node path
  const node = nodePath || process.execPath;
  const scriptPath = join(cwd, script);
  const envFile = envPath ? join(cwd, envPath) : null;

  const lines = [
    `[Unit]`,
    `Description=${description}`,
    `Documentation=https://github.com/hermes-agent/hermes-agent-deploy`,
    `After=network.target`,
    `Wants=network-online.target`,
    `StartLimitIntervalSec=300`,
    `StartLimitBurst=${maxRestarts}`,
    ``,
    `[Service]`,
    `Type=simple`,
    `User=${user}`,
    `WorkingDirectory=${cwd}`,
    ``,
    `# Use absolute path to node — PATH is not loaded in systemd`,
    `ExecStart=${node} ${scriptPath}`,
    ``,
    `# Auto-restart on failure with backoff`,
    `Restart=${restartPolicy}`,
    `RestartSec=${restartSec}`,
    ``,
    `# Environment configuration`,
    `# ⚠️ EnvironmentFile is NOT .env — it's stricter (no quotes for simple values)`,
    envFile ? `EnvironmentFile=${envFile}` : `# EnvironmentFile=/path/to/.env`,
    ``,
    `# Logging — journal captures stdout/stderr`,
    `# ⚠️ If you use console.log, it WILL appear in journalctl`,
    `# BUT only if StandardOutput is journal or inherit (not file)`,
    `StandardOutput=${logOutput}`,
    `StandardError=${logOutput}`,
    `SyslogIdentifier=${name}`,
    ``,
    `# Process limits`,
    `LimitNOFILE=65536`,
    `TimeoutStopSec=30`,
    ``,
    `[Install]`,
    `WantedBy=multi-user.target`,
  ];

  return lines.join('\n') + '\n';
}

/**
 * Install a systemd service file and enable it.
 *
 * @param {string} name       - Service name
 * @param {string} unitContent - Full systemd unit file content
 * @returns {Promise<void>}
 */
export async function install(name, unitContent) {
  const servicePath = `/etc/systemd/system/${name}.service`;

  // Write the unit file
  await writeFile(servicePath, unitContent, 'utf-8');

  // Reload systemd daemon to pick up new service
  await execAsync('systemctl daemon-reload');

  // Enable the service to start on boot
  try {
    await execAsync(`systemctl enable ${name}`);
  } catch (err) {
    console.warn(`Warning: Could not enable service: ${err.message}`);
    // Not fatal — user may need to run with sudo
  }
}

/**
 * Uninstall a systemd service: disable, stop, and remove unit file.
 *
 * @param {string} name - Service name
 * @returns {Promise<void>}
 */
export async function uninstall(name) {
  const servicePath = `/etc/systemd/system/${name}.service`;

  try {
    // Stop if running
    try {
      await execAsync(`systemctl stop ${name}`);
    } catch {
      // Service may not be running — that's OK
    }

    // Disable from boot
    try {
      await execAsync(`systemctl disable ${name}`);
    } catch {
      // May not be enabled — that's OK
    }

    // Remove the unit file
    try {
      await access(servicePath);
      await unlink(servicePath);
    } catch {
      // File may not exist — that's OK
    }

    // Reload daemon
    await execAsync('systemctl daemon-reload');
  } catch (err) {
    throw new Error(`Failed to uninstall service ${name}: ${err.message}`);
  }
}

/**
 * Check if a systemd service is installed and enabled.
 *
 * @param {string} name - Service name
 * @returns {Promise<{installed: boolean, enabled: boolean, active: boolean}>}
 */
export async function getServiceStatus(name) {
  const result = { installed: false, enabled: false, active: false };

  try {
    await execAsync(`systemctl is-enabled ${name}`);
    result.installed = true;
    result.enabled = true;
  } catch {
    // Check if it exists at all
    try {
      await execAsync(`systemctl cat ${name}`);
      result.installed = true;
    } catch {
      return result;
    }
  }

  try {
    await execAsync(`systemctl is-active ${name}`);
    result.active = true;
  } catch {
    // Not active
  }

  return result;
}
