/**
 * Telegram Alert System
 *
 * Sends formatted alert messages to Telegram when agents crash, recover,
 * or fail health checks. Uses native fetch (Node 18+), zero dependencies.
 *
 * ⚠️  PITFALLS:
 *   1. Telegram Bot API rate limits: ~30 messages/second per bot,
 *      ~20 messages/minute per chat. Don't spam alerts on every check.
 *   2. Messages have a 4096 character limit. Truncate long error messages.
 *   3. Bot must be started by the user (user must send /start to bot)
 *      before the bot can send messages to that chat.
 */

/**
 * Send a message to a Telegram chat via the Bot API.
 *
 * @param {string} botToken - Telegram bot token (from @BotFather)
 * @param {string} chatId   - Target chat ID (user, group, or channel)
 * @param {string} message  - Message text (supports Markdown formatting)
 * @returns {Promise<Object>} Telegram API response
 */
export async function sendAlert(botToken, chatId, message) {
  if (!botToken || !chatId) {
    throw new Error('Telegram botToken and chatId are required');
  }

  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;

  // Truncate to Telegram's 4096 char limit
  const text = message.length > 4096 ? message.slice(0, 4090) + '...' : message;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'Markdown',
        disable_web_page_preview: true,
      }),
    });

    const data = await response.json();

    if (!data.ok) {
      throw new Error(`Telegram API error: ${data.description || 'Unknown error'}`);
    }

    return data;
  } catch (err) {
    console.error(`[Alert] Failed to send Telegram message: ${err.message}`);
    throw err;
  }
}

/**
 * Format a health check failure alert.
 *
 * @param {string} name    - Agent/process name
 * @param {string} status  - HTTP status code or error
 * @param {Object} details - Additional details { latency, error, url }
 * @returns {string} Formatted Markdown message
 */
export function formatHealthAlert(name, status, details = {}) {
  const lines = [
    `🚨 *Health Check Failed*`,
    ``,
    `*Agent:* \`${name}\``,
    `*Status:* \`${status}\``,
  ];

  if (details.latency) {
    lines.push(`*Latency:* ${details.latency}ms`);
  }
  if (details.error) {
    lines.push(`*Error:* \`${details.error}\``);
  }
  if (details.url) {
    lines.push(`*URL:* ${details.url}`);
  }

  lines.push('');
  lines.push(`⏰ ${new Date().toISOString()}`);
  lines.push('');
  lines.push('_Check server logs for details: `hermes-deploy logs ' + name + '`_');

  return lines.join('\n');
}

/**
 * Format a crash/down alert.
 *
 * @param {string} name  - Agent/process name
 * @param {string} error - Error message or reason
 * @returns {string} Formatted Markdown message
 */
export function formatCrashAlert(name, error) {
  const lines = [
    `💥 *Agent Crashed*`,
    ``,
    `*Agent:* \`${name}\``,
    `*Error:* \`${error}\``,
    ``,
    `⏰ ${new Date().toISOString()}`,
    ``,
    `PM2 will auto-restart the process.`,
    `_If this persists, check: \`hermes-deploy logs ${name}\`_`,
  ];

  return lines.join('\n');
}

/**
 * Format a recovery notification.
 *
 * @param {string} name     - Agent/process name
 * @param {string} downtime - How long the agent was down
 * @returns {string} Formatted Markdown message
 */
export function formatRecoveryAlert(name, downtime) {
  const lines = [
    `✅ *Agent Recovered*`,
    ``,
    `*Agent:* \`${name}\``,
    `*Downtime:* ${downtime}`,
    ``,
    `⏰ ${new Date().toISOString()}`,
  ];

  return lines.join('\n');
}
