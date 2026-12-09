import 'dotenv/config';
import { randomUUID } from 'node:crypto';

import fse from 'fs-extra';

type Setting = 'WHATSAPP_CHAT_ID' | 'DATA_FILE' | 'SPOTIFY_ACCESS_TOKEN' | 'SPOTIFY_REFRESH_TOKEN';
const envPath = process.env.DOTENV_CONFIG_PATH || '.env';

export function requiredSetting(key: string): string {
  const value = process.env[key]?.trim();
  if (!value) {
    throw new Error(`Set ${key} in your environment or .env file.`);
  }
  return value;
}

export async function saveSettings(settings: Partial<Record<Setting, string>>): Promise<void> {
  const values = Object.entries(settings).map(([key, value]) => {
    // dotenv supports literal single, double and backtick quotes.
    const quote = ["'", '"', '`'].find(
      (candidate) => !value.includes(candidate) && (candidate !== '"' || !/\\[nr]/.test(value)),
    );
    if (!quote || /[\r\n]/.test(value)) {
      throw new Error(`Cannot save ${key} as a single .env value.`);
    }
    return [key, `${key}=${quote}${value}${quote}`] as const;
  });

  let content = '';
  try {
    content = await fse.readFile(envPath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }

  const newline = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = content ? content.replace(/\r?\n$/, '').split(/\r?\n/) : [];
  for (const [key, assignment] of values) {
    const pattern = new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=`);
    const index = lines.findIndex((line) => pattern.test(line));
    if (index === -1) {
      lines.push(assignment);
    } else {
      lines[index] = assignment;
      for (let duplicate = lines.length - 1; duplicate > index; duplicate--) {
        if (pattern.test(lines[duplicate])) lines.splice(duplicate, 1);
      }
    }
  }

  const temporary = `${envPath}.${randomUUID()}.tmp`;
  await fse.outputFile(temporary, lines.join(newline) + newline, {
    mode: 0o600,
  });
  try {
    await fse.rename(temporary, envPath);
  } finally {
    await fse.remove(temporary);
  }
  Object.assign(process.env, settings);
}
