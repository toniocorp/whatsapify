export const spotifyTrackIdRegex = /(?:track-id=|track\/|spotify:track:)([a-zA-Z0-9]{22})/g;

export function extractSpotifyTrackIds(text) {
  if (!text) {
    return [];
  }

  const matches = [...text.matchAll(spotifyTrackIdRegex)];
  return [...new Set(matches.map((match) => match[1]))];
}
