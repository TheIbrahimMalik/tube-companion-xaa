import { createRemoteJWKSet, jwtVerify } from 'jose';
import { OAuthError, OAuthErrorCode } from '@modelcontextprotocol/server';

// Scopes this resource understands. Register the same names in xaa.dev.
export const SCOPES = {
  READ: 'tube.read', // public information: line status, journey planning, slang
  OYSTER: 'oyster.use', // personal: balance, top-ups, bookings, history
};

// --- Already done for you ------------------------------------------------------

/** The Authorization Server's public keys, fetched and cached on demand. */
export const remoteJwks = (authUrl) => createRemoteJWKSet(new URL('/jwks', authUrl));

/** Fetches RFC 8414 metadata so the 401 challenge can point clients at the Auth Server. */
export async function fetchAuthServerMetadata(authUrl) {
  const url = new URL('/.well-known/oauth-authorization-server', authUrl);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url}: HTTP ${res.status}`);
  return res.json();
}

// --- STEP 1: your turn ---------------------------------------------------------

/**
 * Returns the token verifier consumed by requireBearerAuth on every request.
 *
 * Validates the RS256 signature against the Authorization Server's JWKS, and
 * checks issuer, expiry, and required claims (exp, sub, aud). On failure it
 * throws OAuthError(InvalidToken) so the SDK returns a 401 with a
 * WWW-Authenticate challenge. On success it returns an AuthInfo object
 * containing the token's scopes, the resource URL (from aud), and the subject
 * in extra.sub for per-traveller isolation.
 *
 * @param {{ issuer: string, jwks: Parameters<typeof jwtVerify>[1] }} options
 */
export function createTokenVerifier({ issuer, jwks }) {
  return {
    async verifyAccessToken(token) {
      try {
        const { payload } = await jwtVerify(token, jwks, {
          issuer,
          algorithms: ['RS256'],
          requiredClaims: ['exp', 'sub', 'aud'],
        });

        const aud = Array.isArray(payload.aud)
          ? payload.aud[0]
          : payload.aud;

        return {
          token,
          clientId: payload.client_id ?? '',
          scopes: (payload.scope ?? '').split(' ').filter(Boolean),
          expiresAt: payload.exp,
          resource: new URL(aud),
          extra: { sub: payload.sub },
        };
      } catch (err) {
        throw new OAuthError(
          OAuthErrorCode.InvalidToken,
          `Token rejected: ${err.code ?? err.message}`
        );
      }
    },
  };
}
