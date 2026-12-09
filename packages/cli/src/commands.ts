import {
  addTracksToPlaylist,
  extractSpotifyTrackIds,
  parseContributions,
  summarizeContributions,
} from '@whatsapify/core';
import fse from 'fs-extra';
import inquirer from 'inquirer';
import ora from 'ora';

import { saveSettings } from './config.js';
import { writeContributionReports } from './reports.js';
import { getSpotifyAccessToken } from './spotify/tokens.js';
import { listChats, readChatMessages } from './whatsapp.js';

const defaultFile = () => process.env.DATA_FILE || './data.txt';
const validatePlaylistId = (id: string) =>
  /^[0-9A-Za-z]{22}$/.test(id) || 'Enter a 22-character Spotify playlist ID.';
const validateChatId = (id: string) =>
  /^[\w-]+@(g\.us|c\.us|broadcast|lid|newsletter)$/.test(id) || 'Enter a WhatsApp chat ID.';
const validLimit = (limit: number) => Number.isSafeInteger(limit) && limit > 0;

async function promptForText(
  message: string,
  value?: string,
  validate?: (input: string) => true | string,
) {
  const { answer } = await inquirer.prompt<{ answer: string }>([
    {
      type: 'input',
      name: 'answer',
      message,
      default: value,
      filter: (input: string) => input.trim(),
      validate: validate ?? ((input: string) => Boolean(input) || 'A value is required.'),
    },
  ]);
  return answer;
}

async function confirm(message: string) {
  const { answer } = await inquirer.prompt<{ answer: boolean }>([
    { type: 'confirm', name: 'answer', message, default: true },
  ]);
  return answer;
}

async function importTracks(playlistId: string, ids: string[]) {
  const validation = validatePlaylistId(playlistId);
  if (validation !== true) throw new Error(validation);
  if (!ids.length) {
    console.log('No Spotify tracks found.');
    return;
  }
  const spinner = ora(`Checking ${ids.length} unique Spotify tracks...`).start();
  try {
    const added = await addTracksToPlaylist(playlistId, ids, getSpotifyAccessToken, fetch);
    spinner.succeed(
      added
        ? `Added ${added} tracks to the playlist.`
        : 'All tracks already exist in the playlist.',
    );
  } catch (error) {
    spinner.stop();
    throw error;
  }
}

export async function importFile(
  options: { file?: string; playlist?: string } = {},
  interactive = false,
) {
  const file =
    options.file ??
    (interactive
      ? await promptForText('Path to the file containing Spotify tracks:', defaultFile())
      : defaultFile());
  const playlist =
    options.playlist ??
    (interactive
      ? await promptForText(
          'Spotify playlist ID:',
          process.env.SPOTIFY_PLAYLIST_ID,
          validatePlaylistId,
        )
      : (process.env.SPOTIFY_PLAYLIST_ID ?? ''));
  await importTracks(playlist, extractSpotifyTrackIds(await fse.readFile(file, 'utf8')));
}

export async function importWhatsApp(
  options: { chat?: string; playlist?: string; limit?: number } = {},
  interactive = false,
) {
  const chat =
    options.chat ??
    (interactive
      ? await promptForText('WhatsApp chat ID:', process.env.WHATSAPP_CHAT_ID, validateChatId)
      : (process.env.WHATSAPP_CHAT_ID ?? ''));
  const playlist =
    options.playlist ??
    (interactive
      ? await promptForText(
          'Spotify playlist ID:',
          process.env.SPOTIFY_PLAYLIST_ID,
          validatePlaylistId,
        )
      : (process.env.SPOTIFY_PLAYLIST_ID ?? ''));
  const chatValidation = validateChatId(chat);
  if (chatValidation !== true) throw new Error(chatValidation);
  const playlistValidation = validatePlaylistId(playlist);
  if (playlistValidation !== true) throw new Error(playlistValidation);

  let limit = options.limit;
  if (limit === undefined && interactive && !(await confirm('Fetch all available messages?'))) {
    const input = await promptForText(
      'How many messages should be scanned?',
      '1000',
      (value) => validLimit(Number(value)) || 'Enter a positive integer.',
    );
    limit = Number(input);
  }
  if (limit !== undefined && !validLimit(limit))
    throw new Error('Message limit must be a positive integer.');

  console.log('Loading WhatsApp messages...');
  const messages = await readChatMessages(chat, limit ?? Infinity);
  console.log(`Scanned ${messages.length} messages.`);
  const ids = new Set(messages.flatMap(extractSpotifyTrackIds));
  await importTracks(playlist, [...ids]);
}

export async function selectChat() {
  console.log('Loading WhatsApp chats...');
  const chats = await listChats();
  if (!chats.length) {
    console.log('No WhatsApp chats found.');
    return;
  }
  const choices = chats
    .map((chat) => ({
      name: `${chat.name || chat.id.user} (${chat.isGroup ? 'Group' : 'Contact'}) - ${chat.id._serialized}`,
      value: chat.id._serialized,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const { chat } = await inquirer.prompt<{ chat: string }>([
    {
      type: 'list',
      name: 'chat',
      message: 'Select a chat:',
      choices,
      pageSize: 20,
    },
  ]);
  console.log(`Selected chat ID: ${chat}`);
  if (await confirm('Save this chat ID as the default in .env?')) {
    await saveSettings({ WHATSAPP_CHAT_ID: chat });
  }
}

export async function analyzeContributions(options: { file?: string } = {}, interactive = false) {
  const file =
    options.file ??
    (interactive
      ? await promptForText('Path to the WhatsApp chat export:', defaultFile())
      : defaultFile());
  const contributions = parseContributions(await fse.readFile(file, 'utf8'));
  await writeContributionReports(contributions);
  const { linkCount, contributorCount } = summarizeContributions(contributions);
  console.log(`Found ${linkCount} links from ${contributorCount} contributors.`);
  for (const { username, tracks } of contributions.slice(0, 10)) {
    console.log(`  ${username}: ${tracks.length}`);
  }
  console.log('Wrote user_contributions.csv and detailed_contributions.txt.');
  if (interactive && (await confirm('Save this file path as the default in .env?'))) {
    await saveSettings({ DATA_FILE: file });
  }
}
