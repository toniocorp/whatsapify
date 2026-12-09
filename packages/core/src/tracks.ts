export function extractSpotifyTrackIds(text: string): string[] {
  const pattern = /(?:track\/|track-id=|spotify:track:)([0-9A-Za-z]{22})(?![0-9A-Za-z])/g;
  return [...new Set(Array.from(text.matchAll(pattern), (match) => match[1]))];
}
