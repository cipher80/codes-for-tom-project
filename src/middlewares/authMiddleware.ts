import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { UnauthorizedError } from '../errors/AppError';
import type { ISessionRepository } from '../repositories/interfaces/ISessionRepository';
import type { IUserRepository } from '../repositories/interfaces/IUserRepository';

interface JwtTokenPayload {
  sub: string;
  jti: string;
  email: string;
  name: string;
}

export class AuthMiddleware {
  constructor(
    private readonly sessionRepository: ISessionRepository,
    private readonly userRepository: IUserRepository
  ) {}

  public authenticate = async (
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        throw new UnauthorizedError('Missing or invalid Authorization header');
      }

      const token = authHeader.slice(7).trim();
      if (!token) {
        throw new UnauthorizedError('Missing authentication token');
      }

      let decoded: JwtTokenPayload;
      try {
        decoded = jwt.verify(token, env.JWT_SECRET) as JwtTokenPayload;
      } catch {
        throw new UnauthorizedError('Invalid or expired authentication token');
      }

      if (!decoded.sub || !decoded.jti) {
        throw new UnauthorizedError('Malformed token payload');
      }

      const session = await this.sessionRepository.findById(decoded.jti);
      if (!session || session.revokedAt !== null || session.expiresAt <= new Date()) {
        throw new UnauthorizedError('Session has been revoked or expired');
      }

      const user = await this.userRepository.findById(decoded.sub);
      if (!user) {
        throw new UnauthorizedError('Authenticated user no longer exists');
      }

      req.user = {
        id: user.id,
        email: user.email,
        name: user.name,
      };
      req.tokenJti = decoded.jti;
      next();
    } catch (error) {
      next(error);
    }
  };
}
