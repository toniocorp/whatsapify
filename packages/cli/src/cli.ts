#!/usr/bin/env node

import { Command } from 'commander';
import inquirer from 'inquirer';

import { analyzeContributions, importFile, importWhatsApp, selectChat } from './commands.js';
import { authenticateSpotify } from './spotify/auth.js';

const actions = [
  { name: 'Authenticate with Spotify', run: authenticate },
  { name: 'Select WhatsApp chat', run: selectChat },
  { name: 'Import tracks from WhatsApp', run: () => importWhatsApp({}, true) },
  { name: 'Import tracks from file', run: () => importFile({}, true) },
  {
    name: 'Analyze user contributions',
    run: () => analyzeContributions({}, true),
  },
];

async function authenticate() {
  await authenticateSpotify();
  console.log('Spotify authentication completed.');
}

function reportError(error: unknown) {
  console.error(error instanceof Error ? error.message : String(error));
}

async function wizard() {
  if (!process.stdin.isTTY) {
    program.outputHelp();
    return;
  }
  while (true) {
    const { run } = await inquirer.prompt<{
      run: (() => Promise<void>) | null;
    }>([
      {
        type: 'list',
        name: 'run',
        message: 'What would you like to do?',
        choices: [
          ...actions.map(({ name, run }) => ({ name, value: run })),
          { name: 'Exit', value: null },
        ],
      },
    ]);
    if (!run) return;
    let retry: boolean;
    do {
      try {
        await run();
        break;
      } catch (error) {
        reportError(error);
        ({ retry } = await inquirer.prompt<{ retry: boolean }>([
          {
            type: 'confirm',
            name: 'retry',
            message: 'Try again?',
            default: true,
          },
        ]));
      }
    } while (retry);
  }
}

const program = new Command()
  .name('whatsapify')
  .description('Import Spotify tracks from WhatsApp or text files')
  .version('1.0.0')
  .action(wizard);

program.command('auth').description('Authenticate with Spotify').action(authenticate);
program.command('select-chat').description('Choose a WhatsApp chat').action(selectChat);
program
  .command('from-file')
  .description('Import Spotify tracks from a text file')
  .option('--file <path>', 'input file')
  .option('--playlist <id>', 'Spotify playlist ID')
  .action((options) => importFile(options));
program
  .command('from-whatsapp')
  .description('Import Spotify tracks from WhatsApp')
  .option('--chat <id>', 'WhatsApp chat ID')
  .option('--playlist <id>', 'Spotify playlist ID')
  .option('--limit <count>', 'number of recent messages to scan', Number)
  .action((options) => importWhatsApp(options));
program
  .command('analyze-contributions')
  .description('Generate contribution reports from a WhatsApp export')
  .option('--file <path>', 'WhatsApp export file')
  .action((options) => analyzeContributions(options));

try {
  await program.parseAsync();
} catch (error) {
  reportError(error);
  process.exitCode = 1;
}
