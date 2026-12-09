<<<<<<< HEAD
export const spotifyTrackIdRegex = /(?:track-id=|track\/|spotify:track:)([a-zA-Z0-9]{22})/g;

export function extractSpotifyTrackIds(text) {
  if (!text) {
    return [];
  }

  const matches = [...text.matchAll(spotifyTrackIdRegex)];
  return [...new Set(matches.map((match) => match[1]))];
}
=======
export const spotifyTrackIdRegex = /(?:track\/|track-id=)([0-9A-Za-z]{22})/g;
>>>>>>> 1233b51245f84155ccf93545ea592fef741c8e95
