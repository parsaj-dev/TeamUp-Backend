import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { passportJwtSecret } from 'jwks-rsa';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { UserService } from '../users/user.service';
import { User } from '../users/user.entity';

interface CognitoIdClaims {
  sub?: string;
  token_use?: string;
  exp?: number;
  email?: string;
  email_verified?: boolean | string;
  given_name?: string;
  family_name?: string;
  preferred_username?: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly userService: UserService,
  ) {
    const region = config.getOrThrow<string>('AWS_REGION');
    const pool = config.getOrThrow<string>('COGNITO_USER_POOL_ID');
    const defaultIssuer = `https://cognito-idp.${region}.amazonaws.com/${pool}`;
    const issuer = config.get<string>('COGNITO_ISSUER') || defaultIssuer;

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKeyProvider: passportJwtSecret({
        cache: true,
        rateLimit: true,
        jwksRequestsPerMinute: 5,
        timeout: 2_000,
        jwksUri:
          config.get<string>('COGNITO_JWKS_URI') ||
          `${issuer}/.well-known/jwks.json`,
      }),
      algorithms: ['RS256'],
      audience: config.getOrThrow<string>('COGNITO_CLIENT_ID'),
      issuer,
    });
  }

  async validate(payload: CognitoIdClaims): Promise<User> {
    if (
      payload.token_use !== 'id' ||
      typeof payload.sub !== 'string' ||
      !payload.sub ||
      typeof payload.exp !== 'number' ||
      !Number.isFinite(payload.exp)
    ) {
      throw new UnauthorizedException('Invalid Cognito ID token claims');
    }
    const user = await this.userService.findByCognitoSub(payload.sub);
    if (user) return user;

    if (typeof payload.email !== 'string' || !payload.email.trim()) {
      throw new UnauthorizedException(
        'Cognito ID token is missing an email address',
      );
    }

    return this.userService.createOrUpdateFromCognito(
      {
        cognitoSub: payload.sub,
        email: payload.email,
        firstName: payload.given_name ?? '',
        lastName: payload.family_name ?? '',
        preferredUsername: payload.preferred_username ?? '',
      },
      payload.email_verified === true || payload.email_verified === 'true',
    );
  }
}
