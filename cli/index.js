#!/usr/bin/env node

/**
 * hermes-deploy CLI
 *
 * Command-line interface for deploying, managing, and monitoring AI agents.
 * Uses node:util parseArgs — zero external dependencies.
 *
 * Usage:
 *   hermes-deploy start bot.js --name my-bot --env .env
 *   hermes-deploy stop my-bot
 *   hermes-deploy status my-bot
 *   hermes-deploy monitor --interval 60 --telegram
 */

import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { createDeployer } from '../src/index.js';
import { generateService, install } from '../src/systemd.js';
import { getLogs, tailLogs, rotateLogs, searchLogs } from '../src/logs.js';
import { readEnv } from '../src/env.js';
import { writeFile } from 'node:fs/promises';

// ─── Version ────────────────────────────────────────────────────────────────
const VERSION = '1.0.0';

// ─── Help Text ──────────────────────────────────────────────────────────────
const HELP = `
🚀 hermes-deploy v${VERSION} — AI Agent Deployment Toolkit

USAGE:
  hermes-deploy <command> [options]

COMMANDS:
  start <script>     Deploy and start an agent
  stop [name]        Stop a running agent
  restart [name]     Restart an agent (uses PM2 restart, NOT delete+start)
  status [name]      Show agent status (PM2 + health check)
  logs [name]        View agent logs
  health [name]      Run health check
  setup              One-time setup (PM2 startup, systemd)
  monitor            Start continuous health monitoring
  systemd generate   Generate systemd service file
  rotate [name]      Rotate log files
  list               List all managed processes
  version            Show version
  help               Show this help

START OPTIONS:
  --name <name>      Process name (default: hermes-agent)
  --env <path>       Path to .env file (default: .env)
  --port <port>      Port number for health check
  --health-url <url> Health check endpoint URL

LOG OPTIONS:
  --lines <n>        Number of log lines (default: 50)
  --follow           Stream logs in real-time
  --search <pattern> Search logs for pattern

MONITOR OPTIONS:
  --interval <sec>   Check interval in seconds (default: 60)
  --telegram         Send alerts to Telegram (requires TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID)

SYSTEMD OPTIONS:
  --name <name>      Service name
  --user <user>      System user (default: root)
  --output <path>    Write service file to path instead of installing

EXAMPLES:
  hermes-deploy start bot.js --name telegram-bot --env .env
  hermes-deploy stop telegram-bot
  hermes-deploy logs telegram-bot --lines 100 --follow
  hermes-deploy monitor --interval 30 --telegram
  hermes-deploy systemd generate --name my-bot --user ubuntu --output bot.service
`;

// ─── Parse Arguments ────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const command = args[0];

// Sub-commands and positional args
const positional = args.filter((a) => !a.startsWith('--'));
const script = positional[1]; // For 'start <script>'

// Global options parsing
let options;
try {
  options = parseArgs({
    args: args.slice(1),
    options: {
      name:     { type: 'string',  short: 'n', default: 'hermes-agent' },
      env:      { type: 'string',  short: 'e', default: '.env' },
      port:     { type: 'string',  short: 'p' },
      'health-url': { type: 'string' },
      lines:    { type: 'string',  short: 'l', default: '50' },
      follow:   { type: 'boolean', short: 'f', default: false },
      interval: { type: 'string',  short: 'i', default: '60' },
      telegram: { type: 'boolean', short: 't', default: false },
      user:     { type: 'string',  short: 'u', default: 'root' },
      output:   { type: 'string',  short: 'o' },
      search:   { type: 'string',  short: 's' },
      help:     { type: 'boolean', short: 'h', default: false },
      version:  { type: 'boolean', short: 'v', default: false },
    },
    strict: false,
    allowPositionals: true,
  }).values;
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function getDeployer(name) {
  return createDeployer({
    name: name || options.name || 'hermes-agent',
    script: script || 'index.js',
    envPath: options.env,
    port: options.port ? parseInt(options.port) : null,
    healthUrl: options['health-url'] || null,
    telegramToken: process.env.TELEGRAM_BOT_TOKEN,
    telegramChatId: process.env.TELEGRAM_CHAT_ID,
    user: options.user,
  });
}

// ─── Command Router ────────────────────────────────────────────────────────

async function main() {
  if (options.help || command === 'help' || !command) {
    console.log(HELP);
    return;
  }

  if (options.version || command === 'version') {
    console.log(`hermes-deploy v${VERSION}`);
    return;
  }

  switch (command) {
    // ─── START ──────────────────────────────────────────────────────
    case 'start': {
      if (!script) {
        console.error('Error: Script path required. Usage: hermes-deploy start <script>');
        process.exit(1);
      }
      const deployer = getDeployer();
      await deployer.start();
      break;
    }

    // ─── STOP ───────────────────────────────────────────────────────
    case 'stop': {
      const name = positional[1] || options.name;
      const deployer = getDeployer(name);
      await deployer.stop();
      break;
    }

    // ─── RESTART ────────────────────────────────────────────────────
    case 'restart': {
      const name = positional[1] || options.name;
      const deployer = getDeployer(name);
      await deployer.restart();
      break;
    }

    // ─── STATUS ─────────────────────────────────────────────────────
    case 'status': {
      const name = positional[1] || options.name;
      const deployer = getDeployer(name);
      await deployer.status();
      break;
    }

    // ─── LOGS ───────────────────────────────────────────────────────
    case 'logs': {
      const name = positional[1] || options.name;
      const lines = parseInt(options.lines) || 50;

      if (options.search) {
        const results = await searchLogs(name, options.search);
        if (results.length === 0) {
          console.log(`No matches for "${options.search}" in ${name} logs`);
        } else {
          console.log(results.join('\n'));
        }
      } else if (options.follow) {
        console.log(`📡 Streaming logs for ${name} (Ctrl+C to stop)...\n`);
        const tail = tailLogs(name, (line) => console.log(line));
        process.on('SIGINT', () => {
          tail.stop();
          process.exit(0);
        });
      } else {
        const output = await getLogs(name, lines);
        console.log(output);
      }
      break;
    }

    // ─── HEALTH ─────────────────────────────────────────────────────
    case 'health': {
      const name = positional[1] || options.name;
      const deployer = getDeployer(name);
      await deployer.health();
      break;
    }

    // ─── SETUP ──────────────────────────────────────────────────────
    case 'setup': {
      const deployer = getDeployer();
      await deployer.setup();
      break;
    }

    // ─── MONITOR ────────────────────────────────────────────────────
    case 'monitor': {
      const interval = parseInt(options.interval) || 60;
      const deployer = getDeployer();
      deployer.monitor(interval);

      // Keep process alive
      process.on('SIGINT', () => {
        console.log('\nMonitoring stopped.');
        process.exit(0);
      });
      break;
    }

    // ─── SYSTEMD ────────────────────────────────────────────────────
    case 'systemd': {
      const subCmd = positional[1];
      if (subCmd === 'generate') {
        const unitContent = generateService({
          name: options.name,
          script: script || 'index.js',
          envPath: options.env,
          cwd: process.cwd(),
          user: options.user,
        });

        if (options.output) {
          await writeFile(options.output, unitContent, 'utf-8');
          console.log(`✅ Service file written to ${options.output}`);
          console.log(`\nTo install:`);
          console.log(`  sudo cp ${options.output} /etc/systemd/system/`);
          console.log(`  sudo systemctl daemon-reload`);
          console.log(`  sudo systemctl enable ${options.name}`);
        } else {
          console.log(unitContent);
          console.log(`\nTo install, run as root:`);
          console.log(`  sudo hermes-deploy systemd generate --name ${options.name} --output /etc/systemd/system/${options.name}.service`);
        }
      } else {
        console.error('Usage: hermes-deploy systemd generate [--name bot] [--user ubuntu]');
        process.exit(1);
      }
      break;
    }

    // ─── ROTATE ─────────────────────────────────────────────────────
    case 'rotate': {
      const name = positional[1] || options.name;
      const rotated = await rotateLogs(name);
      if (!rotated) {
        console.log(`✅ ${name} logs are within size limits`);
      }
      break;
    }

    // ─── LIST ───────────────────────────────────────────────────────
    case 'list': {
      const { list } = await import('../src/pm2.js');
      const processes = await list();
      if (processes.length === 0) {
        console.log('No managed processes found.');
      } else {
        console.log('\n📋 Managed Processes:\n');
        for (const p of processes) {
          const status = p.status === 'online' ? '✅' : '❌';
          const mem = p.memory ? `${(p.memory / 1024 / 1024).toFixed(1)}MB` : 'N/A';
          console.log(`  ${status} ${p.name} — PID: ${p.pid} | Status: ${p.status} | Mem: ${mem} | Restarts: ${p.restarts}`);
        }
        console.log('');
      }
      break;
    }

    // ─── UNKNOWN ────────────────────────────────────────────────────
    default:
      console.error(`Unknown command: ${command}`);
      console.log('Run "hermes-deploy help" for usage.');
      process.exit(1);
  }
}

main().catch((err) => {
  console.error(`Fatal error: ${err.message}`);
  process.exit(1);
});
