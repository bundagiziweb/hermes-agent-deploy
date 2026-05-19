/**
 * Environment File Management
 *
 * Read, write, update, and backup .env files for AI agent deployments.
 * Handles the common .env format (KEY=VALUE, with and without quotes).
 *
 * ⚠️  PITFALLS:
 *   1. PM2 does NOT re-read .env files on restart. You must use
 *      --update-env or pass variables explicitly.
 *   2. systemd EnvironmentFile format is stricter than .env — it does
 *      NOT allow quoted values unless the value contains spaces.
 *   3. Always backup before modifying .env — a typo can break your agent.
 *   4. Comments (# lines) are preserved in updates but stripped in readEnv.
 */

import { readFile, writeFile, copyFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';

/**
 * Read an .env file and return key-value pairs.
 *
 * @param {string} path - Path to .env file
 * @returns {Promise<Object>} Key-value pairs { KEY: VALUE }
 */
export async function readEnv(path) {
  if (!existsSync(path)) {
    return {};
  }

  const content = await readFile(path, 'utf-8');
  const vars = {};

  for (const line of content.split('\n')) {
    const trimmed = line.trim();

    // Skip comments and empty lines
    if (!trimmed || trimmed.startsWith('#')) continue;

    // Find first = sign (values may contain =)
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) continue;

    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();

    // Remove surrounding quotes if present
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    vars[key] = value;
  }

  return vars;
}

/**
 * Write an .env file from key-value pairs.
 *
 * @param {string} path - Path to .env file
 * @param {Object} vars - Key-value pairs
 * @returns {Promise<void>}
 */
export async function writeEnv(path, vars) {
  const lines = Object.entries(vars).map(([key, value]) => {
    // Quote values that contain spaces or special characters
    if (typeof value === 'string' && /[\s#"'=]/.test(value)) {
      return `${key}="${value}"`;
    }
    return `${key}=${value}`;
  });

  await writeFile(path, lines.join('\n') + '\n', 'utf-8');
}

/**
 * Update a single key in an .env file.
 * Preserves comments and other entries.
 *
 * @param {string} path  - Path to .env file
 * @param {string} key   - Variable name
 * @param {string} value - New value
 * @returns {Promise<boolean>} true if updated, false if added
 */
export async function updateEnv(path, key, value) {
  let content = '';

  if (existsSync(path)) {
    content = await readFile(path, 'utf-8');
  }

  const lines = content.split('\n');
  let found = false;

  // Quote values with spaces
  const formatted = typeof value === 'string' && /[\s#"'=]/.test(value)
    ? `${key}="${value}"`
    : `${key}=${value}`;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();

    // Match existing key (exact match at start of line)
    if (trimmed.startsWith(`${key}=`) || trimmed.startsWith(`${key} =`)) {
      lines[i] = formatted;
      found = true;
      break;
    }
  }

  if (!found) {
    // Append new variable
    if (lines[lines.length - 1].trim() !== '') {
      lines.push('');
    }
    lines.push(formatted);
  }

  await writeFile(path, lines.join('\n'), 'utf-8');
  return found;
}

/**
 * Create a timestamped backup of an .env file.
 *
 * @param {string} path - Path to .env file
 * @returns {Promise<string>} Path to backup file
 */
export async function backupEnv(path) {
  if (!existsSync(path)) {
    throw new Error(`File not found: ${path}`);
  }

  const timestamp = new Date()
    .toISOString()
    .replace(/[:.]/g, '-')
    .slice(0, 19);

  const backupPath = `${path}.backup-${timestamp}`;
  await copyFile(path, backupPath);

  return backupPath;
}

/**
 * Compare two .env files and return changed keys.
 *
 * @param {string} path1 - First .env file path
 * @param {string} path2 - Second .env file path
 * @returns {Promise<{added: string[], removed: string[], changed: string[]}>}
 */
export async function diffEnv(path1, path2) {
  const [env1, env2] = await Promise.all([readEnv(path1), readEnv(path2)]);

  const keys1 = new Set(Object.keys(env1));
  const keys2 = new Set(Object.keys(env2));

  const added = [...keys2].filter((k) => !keys1.has(k));
  const removed = [...keys1].filter((k) => !keys2.has(k));
  const changed = [...keys1].filter((k) => keys2.has(k) && env1[k] !== env2[k]);

  return { added, removed, changed };
}
