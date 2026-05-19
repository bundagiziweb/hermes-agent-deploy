# 🚀 AI Agent Deployment Toolkit

**PM2, systemd, Health Checks, Telegram Alerts — Zero Dependencies**

[![npm version](https://img.shields.io/npm/v/hermes-agent-deploy.svg)](https://www.npmjs.com/package/hermes-agent-deploy)
[![license](https://img.shields.io/npm/l/hermes-agent-deploy.svg)](https://github.com/hermes-agent/hermes-agent-deploy/blob/main/LICENSE)
[![node version](https://img.shields.io/node/v/hermes-agent-deploy.svg)](https://nodejs.org)

A production-ready CLI and library for deploying, managing, and monitoring **any** AI agent on Linux VPS. Works with Telegram bots, WhatsApp bots, Discord bots, custom agents, or any Node.js process.

**Zero external dependencies.** Built entirely on Node.js built-ins.

---

## ✨ Features

- **PM2 Lifecycle** — Start, stop, restart, status, logs. Proper restart (not delete+start)
- **systemd Services** — Auto-generate unit files. Boot persistence. Auto-restart on crash
- **Health Monitoring** — HTTP endpoint checks, process status, port monitoring
- **Telegram Alerts** — Crash, recovery, and health failure notifications
- **Environment Management** — Read, write, update, backup, diff .env files
- **Log Management** — View, stream, search, rotate logs
- **Zero Dependencies** — No npm audit vulnerabilities. Just Node.js built-ins
- **ESM Native** — Modern JavaScript modules throughout
- **CLI + Library** — Use as a command-line tool or import as a library

---

## 📦 Quick Start

### 1. Install

```bash
npm install -g hermes-agent-deploy
```

### 2. Deploy Your Agent

```bash
# Start your agent with PM2
hermes-deploy start bot.js --name my-agent --env .env --port 3000

# Check status
hermes-deploy status my-agent

# View logs
hermes-deploy logs my-agent --lines 100 --follow
```

### 3. Set Up Monitoring

```bash
# One-time: configure PM2 boot persistence and systemd
hermes-deploy setup

# Start health monitoring with Telegram alerts
export TELEGRAM_BOT_TOKEN="your-alert-bot-token"
export TELEGRAM_CHAT_ID="your-chat-id"
hermes-deploy monitor --interval 60 --telegram
```

That's it. Your agent is deployed, monitored, and will survive reboots.

---

## 📋 CLI Reference

### `hermes-deploy start <script>`

Deploy and start an AI agent with PM2.

```bash
hermes-deploy start bot.js --name my-bot --env .env --port 3000
```

**Options:**
- `--name, -n` — Process name (default: `hermes-agent`)
- `--env, -e` — Path to .env file (default: `.env`)
- `--port, -p` — Port for health check
- `--health-url` — Health endpoint URL

### `hermes-deploy stop [name]`

Stop a running agent.

```bash
hermes-deploy stop my-bot
```

### `hermes-deploy restart [name]`

Restart an agent using PM2 restart (NOT delete+start — see Pitfalls).

```bash
hermes-deploy restart my-bot
```

### `hermes-deploy status [name]`

Show full status: PM2 process info + health check + port check.

```bash
hermes-deploy status my-bot
```

### `hermes-deploy logs [name]`

View agent logs with filtering and streaming.

```bash
hermes-deploy logs my-bot --lines 100          # Last 100 lines
hermes-deploy logs my-bot --follow             # Stream in real-time
hermes-deploy logs my-bot --search "error"     # Search for pattern
```

### `hermes-deploy health [name]`

Run a health check.

```bash
hermes-deploy health my-bot
```

### `hermes-deploy setup`

One-time setup: configure PM2 startup and systemd service.

```bash
hermes-deploy setup
```

### `hermes-deploy monitor`

Start continuous health monitoring with optional Telegram alerts.

```bash
hermes-deploy monitor --interval 60 --telegram
```

### `hermes-deploy systemd generate`

Generate a systemd service file.

```bash
hermes-deploy systemd generate --name my-bot --user ubuntu
hermes-deploy systemd generate --name my-bot --output my-bot.service
```

### `hermes-deploy list`

List all PM2-managed processes.

```bash
hermes-deploy list
```

### `hermes-deploy rotate [name]`

Rotate log files when they get too large.

```bash
hermes-deploy rotate my-bot
```

---

## 📚 API Reference

### Library Usage

```javascript
import { createDeployer } from 'hermes-agent-deploy';

const deployer = createDeployer({
  name: 'my-bot',
  script: 'bot.js',
  envPath: '.env',
  port: 3000,
  healthUrl: 'http://localhost:3000/health',
  telegramToken: process.env.TELEGRAM_BOT_TOKEN,
  telegramChatId: process.env.TELEGRAM_CHAT_ID,
});

// Deploy
await deployer.start();
await deployer.status();
await deployer.health();

// Monitor
const monitor = deployer.monitor(60);
monitor.stop();

// Manage
await deployer.restart();
await deployer.stop();
await deployer.logs(100);
await deployer.setup();
```

### Module Imports

```javascript
// Import individual modules
import { start, stop, restart, status, save, startup } from 'hermes-agent-deploy/pm2';
import { generateService, install, uninstall } from 'hermes-agent-deploy/systemd';
import { check, checkProcess, checkPort, startMonitoring } from 'hermes-agent-deploy/health';
import { sendAlert, formatCrashAlert } from 'hermes-agent-deploy/alert';
import { readEnv, writeEnv, updateEnv, backupEnv, diffEnv } from 'hermes-agent-deploy/env';
import { getLogs, tailLogs, rotateLogs, searchLogs } from 'hermes-agent-deploy/logs';
```

### PM2 Module

```javascript
import { start, stop, restart, status, list, save, startup } from 'hermes-agent-deploy/pm2';

await start('my-bot', 'bot.js', { NODE_ENV: 'production' });
await restart('my-bot');  // ⚠️ Uses restart, NOT delete+start
await status('my-bot');   // Returns { found, name, pid, status, restarts, ... }
await list();             // All managed processes
await save();             // Persist process list for reboot
await startup();          // Configure PM2 boot script
```

### systemd Module

```javascript
import { generateService, install, uninstall } from 'hermes-agent-deploy/systemd';

const unit = generateService({
  name: 'my-bot',
  script: 'bot.js',
  cwd: '/opt/my-bot',
  user: 'ubuntu',
});

await install('my-bot', unit);    // Write + enable service
await uninstall('my-bot');        // Disable + remove service
```

### Health Module

```javascript
import { check, checkProcess, checkPort, startMonitoring } from 'hermes-agent-deploy/health';

await check('http://localhost:3000/health', 5000);
// → { status: 200, latency: 42, ok: true, error: null }

await checkProcess('my-bot');
// → { running: true, pid: 12345, uptime: '2h 30m', restarts: 0 }

await checkPort(3000);
// → true

const monitor = startMonitoring({
  name: 'my-bot',
  healthUrl: 'http://localhost:3000/health',
  interval: 60,
  telegramToken: '...',
  telegramChatId: '...',
});
monitor.stop();
```

### Alert Module

```javascript
import { sendAlert, formatCrashAlert, formatRecoveryAlert } from 'hermes-agent-deploy/alert';

await sendAlert('bot-token', 'chat-id', '🚨 Agent down!');
await sendAlert('bot-token', 'chat-id', formatCrashAlert('my-bot', 'OOM Error'));
await sendAlert('bot-token', 'chat-id', formatRecoveryAlert('my-bot', '5 minutes'));
```

### Environment Module

```javascript
import { readEnv, writeEnv, updateEnv, backupEnv, diffEnv } from 'hermes-agent-deploy/env';

const env = await readEnv('.env');
// → { TOKEN: 'abc123', PORT: '3000' }

await backupEnv('.env');
await updateEnv('.env', 'LOG_LEVEL', 'debug');

const diff = await diffEnv('.env', '.env.new');
// → { added: [...], removed: [...], changed: [...] }
```

### Logs Module

```javascript
import { getLogs, tailLogs, rotateLogs, searchLogs } from 'hermes-agent-deploy/logs';

const logs = await getLogs('my-bot', 100);
const errors = await searchLogs('my-bot', 'error|Error');
await rotateLogs('my-bot', 10); // Rotate if >10MB

const tail = tailLogs('my-bot', (line) => console.log(line));
tail.stop();
```

---

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────┐
│                  hermes-deploy CLI                   │
│  start │ stop │ restart │ status │ logs │ monitor   │
└────────────────────┬────────────────────────────────┘
                     │
     ┌───────────────┼───────────────┐
     ▼               ▼               ▼
┌─────────┐   ┌───────────┐   ┌──────────┐
│   PM2   │   │  systemd  │   │  Health  │
│ Manager │   │ Generator │   │ Monitor  │
└────┬────┘   └─────┬─────┘   └────┬─────┘
     │              │              │
     ▼              ▼              ▼
┌─────────┐   ┌───────────┐   ┌──────────┐
│ Process │   │   Unit    │   │ Telegram │
│ Lifecycle│  │   Files   │   │  Alerts  │
└─────────┘   └───────────┘   └──────────┘
     │                             │
     ▼                             ▼
┌─────────────────────────────────────────┐
│              Your AI Agent              │
│   Telegram │ WhatsApp │ Discord │ ...   │
└─────────────────────────────────────────┘
```

---

## ⚠️ Production Pitfalls

These are real issues encountered in production. Read before deploying.

### 1. PM2 `delete` + `start` Kills Your Bot

**Wrong:**
```bash
pm2 delete my-bot && pm2 start bot.js --name my-bot
```

This kills the process, creates a NEW process with a different PID, loses accumulated restart counts, and creates a downtime gap.

**Right:**
```bash
pm2 restart my-bot
```

Restart preserves the same PM2 instance, maintains restart count, and is near-instant.

### 2. PM2 Doesn't Read .env on Restart

PM2 does NOT re-read .env files when you run `pm2 restart`. Your old environment variables persist.

**Fix:** Use `--update-env`:
```bash
pm2 restart my-bot --update-env
```

Or explicitly pass variables:
```bash
hermes-deploy restart my-bot  # This handles it for you
```

### 3. Absolute Path to PM2

When running from cron or systemd, the `PATH` environment variable is not loaded. `pm2` may not be found.

**Fix:** hermes-deploy auto-detects the absolute path to PM2. If it fails, set:
```bash
export PM2_PATH=/usr/local/bin/pm2
```

### 4. systemd Doesn't Load Shell Environment

systemd services run with a minimal environment. Your `nvm`, `rvm`, or custom `PATH` from `.bashrc` is NOT loaded.

**Fix:** Use absolute paths in the service file:
```ini
ExecStart=/usr/bin/node /opt/my-bot/bot.js
```

### 5. console.log in systemd

`console.log` output goes to stdout, which systemd captures in the journal. BUT only if `StandardOutput=journal` is set (the default).

View logs with:
```bash
journalctl -u my-bot -f
```

**NOT** `pm2 logs` — PM2 doesn't capture systemd service logs.

### 6. EnvironmentFile Format Differences

systemd `EnvironmentFile` is stricter than .env:
```ini
# ❌ systemd doesn't like this:
TOKEN="abc123"

# ✅ systemd prefers this:
TOKEN=abc123
```

Quotes are only needed if the value contains spaces.

### 7. PM2 Save + Startup Are Both Required

`pm2 save` alone does NOT survive reboots. You need both:
```bash
pm2 save      # Saves current process list
pm2 startup   # Creates init script for boot
```

### 8. Log Rotation

PM2 logs grow indefinitely. Without rotation, they will fill your disk.

```bash
hermes-deploy rotate my-bot  # Rotate if >10MB
# Or install pm2-logrotate:
# pm2 install pm2-logrotate
```

---

## 🌍 Real-World Example: Telegram Bot with Full Monitoring

```javascript
// deploy.js
import { createDeployer } from 'hermes-agent-deploy';

const deployer = createDeployer({
  name: 'support-bot',
  script: 'bot.js',
  envPath: '.env',
  port: 8080,
  healthUrl: 'http://localhost:8080/health',
  telegramToken: process.env.ALERT_BOT_TOKEN,
  telegramChatId: process.env.OPS_CHAT_ID,
});

// Deploy
await deployer.setup();   // PM2 startup + systemd (once)
await deployer.start();   // Start bot
await deployer.health();  // Verify healthy

// Monitor with alerts
deployer.monitor(30);
```

```bash
# Or via CLI:
hermes-deploy start bot.js --name support-bot --env .env --port 8080
hermes-deploy monitor --interval 30 --telegram
```

When the bot crashes:
```
💥 Agent Crashed
Agent: support-bot
Error: Process not running
⏰ 2025-01-15T03:22:41.000Z
PM2 will auto-restart the process.
```

When it recovers:
```
✅ Agent Recovered
Agent: support-bot
Downtime: 2 minutes
⏰ 2025-01-15T03:24:45.000Z
```

---

## 📄 License

MIT © [Hijrah Assalam](https://github.com/hijrah)
