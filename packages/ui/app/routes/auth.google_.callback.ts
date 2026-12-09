import type { LoaderFunctionArgs } from '@remix-run/cloudflare';
import { redirect } from '@remix-run/cloudflare';

import { googleConfig, readLogin, setUser } from '@/lib/auth.server';
import { fetchGoogleUser } from '@/lib/google.server';
import { GoogleSignInError } from '@/lib/google.server';

export async function loader({ request, context }: LoaderFunctionArgs) {
  const config = googleConfig(request, context.auth);
  const headers = new Headers({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  if (!config) return redirect('/?login=unavailable', { headers });

  const { state, verifier, expiredCookie } = await readLogin(request, config.secret);
  headers.append('Set-Cookie', expiredCookie);
  const params = new URL(request.url).searchParams;
  if (!state || !verifier || params.get('state') !== state) {
    console.warn('Google sign-in callback rejected: missing, expired or mismatched login state.');
    return redirect('/?login=expired', { headers });
  }
  if (params.get('error') === 'access_denied') return redirect('/?login=cancelled', { headers });
  const code = params.get('code');
  if (!code || params.has('error')) return redirect('/?login=failed', { headers });

  try {
    const user = await fetchGoogleUser(config, code, verifier, (url, options) =>
      fetch(url, options),
    );
    headers.append('Set-Cookie', await setUser(request, config.secret, user));
    return redirect('/dashboard', { headers });
  } catch (error) {
    if (error instanceof GoogleSignInError) {
      console.warn('Google sign-in request failed.', {
        stage: error.stage,
        status: error.status,
        providerCode: error.providerCode,
      });
      const credentials =
        error.providerCode === 'invalid_client' || error.providerCode === 'unauthorized_client';
      return redirect(credentials ? '/?login=credentials' : '/?login=failed', { headers });
    }
    console.warn('Google sign-in could not create the session.');
    return redirect('/?login=failed', { headers });
  }
}
