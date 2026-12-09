import { readChatExport } from './chat-export.js';

const linkPatterns = [
  /https:\/\/open\.spotify\.com\/(?:intl-[a-z]+\/)?track\/[a-zA-Z0-9?=&%_-]+/g,
  /https:\/\/(?:www\.|music\.)youtube\.com\/watch\?v=[a-zA-Z0-9?=&%_-]+/g,
  /https:\/\/youtu\.be\/[a-zA-Z0-9?=&%_-]+/g,
  /https:\/\/(?:on\.)?soundcloud\.com\/[a-zA-Z0-9/?=&%_-]+/g,
  /https:\/\/[a-zA-Z0-9-]+\.bandcamp\.com\/[a-zA-Z0-9/?=&%_-]+/g,
  /https:\/\/(?:fr\.)?ra\.co\/events\/[a-zA-Z0-9?=&%_-]+/g,
  /https:\/\/www\.abconcerts\.be\/[a-zA-Z0-9/?=&%_-]+/g,
];

export interface Contribution {
  username: string;
  tracks: string[];
}

export function analyzeChatExport(text: string) {
  const linksByUser = new Map<string, Contribution>();
  const messagesByUser = new Map<string, number>();
  let messageCount = 0;

  for (const { authorPseudo: username, body } of readChatExport(text)) {
    messageCount++;
    messagesByUser.set(username, (messagesByUser.get(username) ?? 0) + 1);
    const links = linkPatterns.flatMap((pattern) => body.match(pattern) ?? []);
    if (!links.length) continue;
    const contribution = linksByUser.get(username) ?? { username, tracks: [] };
    contribution.tracks.push(...links);
    linksByUser.set(username, contribution);
  }

  return {
    messageCount,
    messagesByAuthor: Array.from(messagesByUser, ([username, count]) => ({
      username,
      count,
    })).sort((a, b) => b.count - a.count),
    contributions: [...linksByUser.values()].sort((a, b) => b.tracks.length - a.tracks.length),
  };
}

export function parseContributions(text: string): Contribution[] {
  return analyzeChatExport(text).contributions;
}

export function summarizeContributions(contributions: readonly Contribution[]) {
  return {
    contributorCount: contributions.length,
    linkCount: contributions.reduce((total, contribution) => total + contribution.tracks.length, 0),
  };
}
