import {
  createSign,
  generateKeyPairSync,
  KeyObject,
  randomUUID,
} from 'node:crypto';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { COGNITO_CLIENT, ISSUER } from './e2e-env';

const b64url = (value: Buffer | string) =>
  Buffer.from(value).toString('base64url');

export interface Claims {
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  given_name?: string;
  family_name?: string;
  preferred_username?: string;
  token_use?: string;
  aud?: string;
  iss?: string;
  exp?: number;
  iat?: number;
  [extra: string]: unknown;
}

/**
 * A local stand-in for Cognito's JWKS endpoint plus a token signer. The
 * application verifies tokens with its real JwtStrategy against this server.
 */
export class FakeCognito {
  readonly kid = randomUUID();
  private readonly privateKey: KeyObject;
  private readonly jwk: Record<string, unknown>;
  private server!: Server;
  uri!: string;
  requests = 0;

  constructor() {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
    });
    this.privateKey = privateKey;
    this.jwk = {
      ...publicKey.export({ format: 'jwk' }),
      kid: this.kid,
      alg: 'RS256',
      use: 'sig',
    };
  }

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      if (req.url === '/.well-known/jwks.json') {
        this.requests += 1;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ keys: [this.jwk] }));
      } else {
        res.statusCode = 404;
        res.end();
      }
    });
    await new Promise<void>((resolve) =>
      this.server.listen(0, '127.0.0.1', resolve),
    );
    const { port } = this.server.address() as AddressInfo;
    this.uri = `http://127.0.0.1:${port}/.well-known/jwks.json`;
    process.env.COGNITO_JWKS_URI = this.uri;
  }

  async stop(): Promise<void> {
    delete process.env.COGNITO_JWKS_URI;
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  /** Signs an ID token. Pass `null` for a claim to omit it; `key` signs with a different key. */
  sign(
    claims: Claims,
    options: { kid?: string; alg?: string; key?: KeyObject } = {},
  ): string {
    const now = Math.floor(Date.now() / 1000);
    const payload: Record<string, unknown> = {
      token_use: 'id',
      aud: COGNITO_CLIENT,
      iss: ISSUER,
      iat: now,
      exp: now + 3600,
      email_verified: true,
      ...claims,
    };
    for (const [k, v] of Object.entries(payload)) {
      if (v === null) delete payload[k];
    }
    const header = {
      alg: options.alg ?? 'RS256',
      typ: 'JWT',
      kid: options.kid ?? this.kid,
    };
    const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
    const signature = createSign('RSA-SHA256')
      .update(input)
      .sign(options.key ?? this.privateKey);
    return `${input}.${b64url(signature)}`;
  }

  /** Token for a test person; the sub and email derive from the name. */
  tokenFor(name: string, extra: Claims = {}): string {
    return this.sign({
      sub: `sub-${name}`,
      email: `${name}@example.com`,
      given_name: name[0].toUpperCase() + name.slice(1),
      family_name: 'Tester',
      preferred_username: name,
      ...extra,
    });
  }
}

export { generateKeyPairSync };
