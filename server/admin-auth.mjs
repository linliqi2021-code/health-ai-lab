import { createHash } from 'node:crypto'
import { OAuth2Client } from 'google-auth-library'
import { credential, hash, HttpError, transaction, validToken } from './storage.mjs'

const minute = 60_000
export const oauthDuration = 10 * minute
export const adminDuration = 8 * 60 * minute

export function googleIdentity({ clientId, clientSecret, origin }) {
  const redirect = `${origin}/admin/auth/callback`
  const client = new OAuth2Client(clientId, clientSecret, redirect)
  return {
    url({ state, nonce, verifier }) {
      const challenge = createHash('sha256').update(verifier).digest('base64url')
      return client.generateAuthUrl({
        scope: ['openid', 'email'], state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
        access_type: 'online', prompt: 'select_account'
      })
    },
    async exchange(code, verifier, nonce) {
      const { tokens } = await client.getToken({ code, codeVerifier: verifier })
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: clientId })
      const identity = ticket.getPayload()
      if (identity.nonce !== nonce || identity.email_verified !== true || !identity.sub ||
          !(identity.email?.toLowerCase().endsWith('@gmail.com') || identity.hd)) {
        throw new HttpError(403, 'identity_required')
      }
      return { subject: identity.sub, email: identity.email.toLowerCase() }
    }
  }
}

export function createAdminAuth(db, provider, allowlist, now = Date.now) {
  const allowed = identity => allowlist.has(identity.email.toLowerCase())
  return {
    available: Boolean(provider && allowlist.size),
    begin() {
      if (!this.available) throw new HttpError(503, 'auth_unconfigured')
      const state = credential()
      const browser = credential()
      const nonce = credential()
      const verifier = credential()
      db.prepare('DELETE FROM oauth_flows WHERE expires_at<=?').run(now())
      db.prepare('INSERT INTO oauth_flows VALUES (?,?,?,?,?)')
        .run(hash(state), hash(browser), nonce, verifier, now() + oauthDuration)
      return { browser, url: provider.url({ state, nonce, verifier }) }
    },
    async complete(browser, state, code) {
      if (!this.available || !validToken(state) || !validToken(browser) || !code || code.length > 1000) {
        throw new HttpError(403, 'identity_required')
      }
      const flow = transaction(db, () => {
        const found = db.prepare('SELECT * FROM oauth_flows WHERE state_hash=? AND browser_hash=? AND expires_at>?')
          .get(hash(state), hash(browser), now())
        if (found) db.prepare('DELETE FROM oauth_flows WHERE state_hash=?').run(found.state_hash)
        return found
      })
      if (!flow) throw new HttpError(403, 'identity_required')
      const identity = await provider.exchange(code, flow.verifier, flow.nonce)
      if (!allowed(identity)) throw new HttpError(403, 'researcher_required')
      const token = credential()
      db.prepare('DELETE FROM admin_sessions WHERE expires_at<=?').run(now())
      db.prepare('INSERT INTO admin_sessions VALUES (?,?,?,?)')
        .run(hash(token), identity.subject, identity.email, now() + adminDuration)
      return token
    },
    authenticate(token) {
      if (!validToken(token)) throw new HttpError(401, 'unauthorized')
      const identity = db.prepare('SELECT subject,email FROM admin_sessions WHERE token_hash=? AND expires_at>?')
        .get(hash(token), now())
      if (!identity) throw new HttpError(401, 'unauthorized')
      if (!allowed(identity)) throw new HttpError(403, 'researcher_required')
      return identity
    },
    end(token) {
      if (validToken(token)) db.prepare('DELETE FROM admin_sessions WHERE token_hash=?').run(hash(token))
    }
  }
}
