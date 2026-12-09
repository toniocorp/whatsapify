import { type Contribution } from '@whatsapify/core';
import fse from 'fs-extra';

function csvName(username: string): string {
  const value = /^[=+\-@\t\r]/.test(username) ? "'" + username : username;
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export async function writeContributionReports(contributions: Contribution[]): Promise<void> {
  const csv = [
    'Username,Track Count',
    ...contributions.map(({ username, tracks }) => `${csvName(username)},${tracks.length}`),
  ].join('\n');
  const sections = contributions.map(({ username, tracks }) =>
    [
      `USER: ${username}`,
      `Total Tracks: ${tracks.length}`,
      'Track Links:',
      ...tracks.map((link, index) => `  ${index + 1}. ${link}`),
    ].join('\n'),
  );
  const detailed = [
    'DETAILED USER CONTRIBUTIONS REPORT',
    '='.repeat(37),
    '',
    sections.join(`\n\n${'='.repeat(50)}\n\n`),
  ].join('\n');

  await Promise.all([
    fse.outputFile('user_contributions.csv', csv + '\n'),
    fse.outputFile('detailed_contributions.txt', detailed + '\n'),
  ]);
}
