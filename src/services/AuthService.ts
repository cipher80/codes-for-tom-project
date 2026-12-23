import bcrypt from 'bcryptjs';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../config/env';
import {
  AppError,
  ConflictError,
  InternalServerError,
  NotFoundError,
  UnauthorizedError,
} from '../errors/AppError';
import type { ISocketEmitter } from '../realtime/ISocketEmitter';
import type { ISessionRepository } from '../repositories/interfaces/ISessionRepository';
import type { ITransactionManager } from '../repositories/interfaces/ITransactionManager';
import type {
  IUserRepository,
  PaginatedUsers,
  PublicUserRecord,
  UserRecord,
} from '../repositories/interfaces/IUserRepository';

export interface AuthResponse {
  user: PublicUserRecord;
  token: string;
}

export interface SignupInput {
  name: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export class AuthService {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly sessionRepository: ISessionRepository,
    private readonly transactionManager: ITransactionManager,
    private readonly socketEmitter?: ISocketEmitter
  ) {}

  private toPublicUser(user: UserRecord): PublicUserRecord {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.createdAt,
    };
  }

  private computeSessionExpiry(): Date {
    const match = /^(\d+)([smhd])$/.exec(env.JWT_EXPIRES_IN.trim());
    const now = Date.now();
    if (!match) {
      return new Date(now + 7 * 24 * 60 * 60 * 1000);
    }
    const amount = Number(match[1]);
    const unit = match[2];
    const multipliers: Record<string, number> = {
      s: 1000,
      m: 60 * 1000,
      h: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
    };
    return new Date(now + amount * multipliers[unit]);
  }

  private signToken(user: UserRecord, sessionId: string): string {
    const options: SignOptions = {
      subject: user.id,
      jwtid: sessionId,
      expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
    };
    return jwt.sign({ email: user.email, name: user.name }, env.JWT_SECRET, options);
  }

  public async signup(input: SignupInput): Promise<AuthResponse> {
    try {
      const normalizedEmail = input.email.trim().toLowerCase();
      const passwordHash = await bcrypt.hash(input.password, 12);

      const { user, sessionId } = await this.transactionManager.withTransaction(async (tx) => {
        const existing = await this.userRepository.findByEmail(normalizedEmail, tx);
        if (existing) {
          throw new ConflictError('An account with this email already exists');
        }

        const createdUser = await this.userRepository.create(
          {
            name: input.name.trim(),
            email: normalizedEmail,
            passwordHash,
          },
          tx
        );

        const newSessionId = uuidv4();
        await this.sessionRepository.create(
          {
            id: newSessionId,
            userId: createdUser.id,
            expiresAt: this.computeSessionExpiry(),
          },
          tx
        );

        return { user: createdUser, sessionId: newSessionId };
      });

      const token = this.signToken(user, sessionId);
      return {
        user: this.toPublicUser(user),
        token,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[AuthService.signup] Unexpected error:', error);
      throw new InternalServerError('Failed to register user');
    }
  }

  public async login(input: LoginInput): Promise<AuthResponse> {
    try {
      const normalizedEmail = input.email.trim().toLowerCase();
      const user = await this.userRepository.findByEmail(normalizedEmail);
      if (!user) {
        throw new UnauthorizedError('Invalid email or password');
      }

      const passwordValid = await bcrypt.compare(input.password, user.passwordHash);
      if (!passwordValid) {
        throw new UnauthorizedError('Invalid email or password');
      }

      const sessionId = uuidv4();
      await this.transactionManager.withTransaction(async (tx) => {
        await this.sessionRepository.create(
          {
            id: sessionId,
            userId: user.id,
            expiresAt: this.computeSessionExpiry(),
          },
          tx
        );
      });

      const token = this.signToken(user, sessionId);
      return {
        user: this.toPublicUser(user),
        token,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[AuthService.login] Unexpected error:', error);
      throw new InternalServerError('Failed to authenticate user');
    }
  }

  public async logout(sessionId: string): Promise<void> {
    try {
      await this.transactionManager.withTransaction(async (tx) => {
        await this.sessionRepository.revokeById(sessionId, new Date(), tx);
      });
      this.socketEmitter?.disconnectSession(sessionId);
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[AuthService.logout] Unexpected error:', error);
      throw new InternalServerError('Failed to revoke session');
    }
  }

  public async getProfile(userId: string): Promise<PublicUserRecord> {
    try {
      const user = await this.userRepository.findById(userId);
      if (!user) {
        throw new NotFoundError('User not found');
      }
      return this.toPublicUser(user);
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[AuthService.getProfile] Unexpected error:', error);
      throw new InternalServerError('Failed to fetch user profile');
    }
  }

  public async listUsers(
    requesterId: string,
    pagination: { limit: number; offset: number }
  ): Promise<PaginatedUsers> {
    try {
      return await this.userRepository.listAll(requesterId, pagination);
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[AuthService.listUsers] Unexpected error:', error);
      throw new InternalServerError('Failed to list users');
    }
  }

  public async cleanupExpiredSessions(beforeDate = new Date()): Promise<number> {
    try {
      return await this.sessionRepository.deleteExpiredOrRevoked(beforeDate);
    } catch (error) {
      console.error('[AuthService.cleanupExpiredSessions] Unexpected error:', error);
      throw new InternalServerError('Failed to clean up expired sessions');
    }
  }
}
