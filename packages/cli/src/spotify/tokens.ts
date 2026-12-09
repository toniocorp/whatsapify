import axios from 'axios';

import { requiredSetting, saveSettings } from '../config.js';

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
}

export async function exchangeToken(params: Record<string, string>): Promise<string> {
  const credentials = Buffer.from(
    `${requiredSetting('SPOTIFY_CLIENT_ID')}:${requiredSetting('SPOTIFY_CLIENT_SECRET')}`,
  ).toString('base64');
  const response = await axios.post<TokenResponse>(
    'https://accounts.spotify.com/api/token',
    new URLSearchParams(params),
    {
      headers: { Authorization: `Basic ${credentials}` },
      timeout: 30_000,
      maxRedirects: 0,
      validateStatus: () => true,
    },
  );
  if (response.status !== 200) {
    throw new Error(`Spotify token exchange failed (HTTP ${response.status}).`);
  }

  const tokens = response.data;
  if (!tokens.access_token) throw new Error('Spotify did not return an access token.');
  await saveSettings({
    SPOTIFY_ACCESS_TOKEN: tokens.access_token,
    ...(tokens.refresh_token && {
      SPOTIFY_REFRESH_TOKEN: tokens.refresh_token,
    }),
  });
  return tokens.access_token;
}

export async function getSpotifyAccessToken({
  forceRefresh,
}: {
  forceRefresh: boolean;
}): Promise<string> {
  const accessToken = process.env.SPOTIFY_ACCESS_TOKEN;
  if (accessToken && !forceRefresh) return accessToken;

  const refreshToken = process.env.SPOTIFY_REFRESH_TOKEN;
  if (!refreshToken) {
    throw new Error('Spotify authorization is required. Run the CLI with the auth command.');
  }
  return exchangeToken({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
}
