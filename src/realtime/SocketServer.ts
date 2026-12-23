import type { Server as HttpServer } from 'node:http';
import { createAdapter } from '@socket.io/redis-adapter';
import jwt from 'jsonwebtoken';
import { createClient, type RedisClientType } from 'redis';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { env } from '../config/env';
import type { IChatRepository } from '../repositories/interfaces/IChatRepository';
import type { ISessionRepository } from '../repositories/interfaces/ISessionRepository';
import type { ISocketEmitter } from './ISocketEmitter';

interface SocketAuthPayload {
  sub: string;
  jti: string;
  email: string;
  name: string;
}

interface AuthenticatedSocketData {
  userId: string;
  sessionId: string;
  email: string;
  name: string;
}

export class SocketServer implements ISocketEmitter {
  private readonly io: SocketIOServer;
  private redisPubClient?: RedisClientType;
  private redisSubClient?: RedisClientType;

  constructor(
    httpServer: HttpServer,
    private readonly chatRepository: IChatRepository,
    private readonly sessionRepository: ISessionRepository
  ) {
    this.io = new SocketIOServer(httpServer, {
      cors: {
        origin: env.CORS_ORIGIN === '*' ? '*' : env.CORS_ORIGIN.split(','),
        credentials: true,
      },
    });

    this.registerAuthMiddleware();
    this.registerConnectionHandlers();
  }

  public async enableRedisAdapter(redisUrl: string): Promise<void> {
    const pubClient = createClient({ url: redisUrl }) as RedisClientType;
    const subClient = pubClient.duplicate() as RedisClientType;

    pubClient.on('error', (err) => console.error('[Redis Pub] Error:', err));
    subClient.on('error', (err) => console.error('[Redis Sub] Error:', err));

    await Promise.all([pubClient.connect(), subClient.connect()]);
    this.io.adapter(createAdapter(pubClient, subClient));
    this.redisPubClient = pubClient;
    this.redisSubClient = subClient;
    console.log('[Socket.IO] Redis adapter enabled for horizontal scaling');
  }

  public async close(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.io.close(() => resolve());
    });
    await Promise.all([
      this.redisPubClient?.quit(),
      this.redisSubClient?.quit(),
    ]);
  }

  private userRoom(userId: string): string {
    return `user:${userId}`;
  }

  private chatRoom(chatId: string): string {
    return `chat:${chatId}`;
  }

  private sessionRoom(sessionId: string): string {
    return `session:${sessionId}`;
  }

  private extractToken(socket: Socket): string | null {
    const authToken = socket.handshake.auth?.token;
    if (typeof authToken === 'string' && authToken.trim().length > 0) {
      return authToken.replace(/^Bearer\s+/i, '').trim();
    }

    const headerAuth = socket.handshake.headers.authorization;
    if (typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ')) {
      return headerAuth.slice(7).trim();
    }

    return null;
  }

  private registerAuthMiddleware(): void {
    this.io.use(async (socket, next) => {
      try {
        const token = this.extractToken(socket);
        if (!token) {
          return next(new Error('Authentication token is required'));
        }

        const decoded = jwt.verify(token, env.JWT_SECRET) as SocketAuthPayload;
        if (!decoded.sub || !decoded.jti) {
          return next(new Error('Invalid token payload'));
        }

        const session = await this.sessionRepository.findById(decoded.jti);
        if (!session || session.revokedAt !== null || session.expiresAt <= new Date()) {
          return next(new Error('Session is invalid or expired'));
        }

        const data: AuthenticatedSocketData = {
          userId: decoded.sub,
          sessionId: decoded.jti,
          email: decoded.email,
          name: decoded.name,
        };
        socket.data = data;
        return next();
      } catch {
        return next(new Error('Unauthorized socket connection'));
      }
    });
  }

  private registerConnectionHandlers(): void {
    this.io.on('connection', async (socket) => {
      const { userId, sessionId } = socket.data as AuthenticatedSocketData;

      try {
        await socket.join(this.userRoom(userId));
        await socket.join(this.sessionRoom(sessionId));

        const chatIds = await this.chatRepository.listUserChatIds(userId);
        for (const chatId of chatIds) {
          await socket.join(this.chatRoom(chatId));
        }

        socket.emit('socket:ready', { userId, joinedChats: chatIds });
      } catch {
        socket.emit('socket:error', { message: 'Failed to initialize chat rooms' });
      }

      socket.on('chat:join', async (payload: { chatId?: string }) => {
        try {
          if (!payload?.chatId) {
            socket.emit('socket:error', { message: 'chatId is required' });
            return;
          }
          const isMember = await this.chatRepository.isMember(payload.chatId, userId);
          if (!isMember) {
            socket.emit('socket:error', { message: 'Forbidden: not a member of this chat' });
            return;
          }
          await socket.join(this.chatRoom(payload.chatId));
          socket.emit('chat:joined', { chatId: payload.chatId });
        } catch {
          socket.emit('socket:error', { message: 'Failed to join chat room' });
        }
      });

      socket.on('chat:leave', async (payload: { chatId?: string }) => {
        if (!payload?.chatId) {
          return;
        }
        await socket.leave(this.chatRoom(payload.chatId));
      });

      socket.on('typing:start', async (payload: { chatId?: string }) => {
        try {
          if (!payload?.chatId) return;
          const isMember = await this.chatRepository.isMember(payload.chatId, userId);
          if (!isMember) return;
          socket.to(this.chatRoom(payload.chatId)).emit('typing:start', {
            chatId: payload.chatId,
            userId,
          });
        } catch {
        }
      });

      socket.on('typing:stop', async (payload: { chatId?: string }) => {
        try {
          if (!payload?.chatId) return;
          const isMember = await this.chatRepository.isMember(payload.chatId, userId);
          if (!isMember) return;
          socket.to(this.chatRoom(payload.chatId)).emit('typing:stop', {
            chatId: payload.chatId,
            userId,
          });
        } catch {
        }
      });
    });
  }

  public emitToChat(chatId: string, event: string, payload: unknown): void {
    this.io.to(this.chatRoom(chatId)).emit(event, payload);
  }

  public emitToUser(userId: string, event: string, payload: unknown): void {
    this.io.to(this.userRoom(userId)).emit(event, payload);
  }

  public emitToUsers(userIds: string[], event: string, payload: unknown): void {
    const uniqueIds = Array.from(new Set(userIds));
    for (const userId of uniqueIds) {
      this.io.to(this.userRoom(userId)).emit(event, payload);
    }
  }

  public joinUsersToChat(userIds: string[], chatId: string): void {
    const room = this.chatRoom(chatId);
    for (const userId of Array.from(new Set(userIds))) {
      this.io.in(this.userRoom(userId)).socketsJoin(room);
    }
  }

  public leaveUserFromChat(userId: string, chatId: string): void {
    this.io.in(this.userRoom(userId)).socketsLeave(this.chatRoom(chatId));
  }

  public disconnectSession(sessionId: string): void {
    this.io.in(this.sessionRoom(sessionId)).disconnectSockets(true);
  }

  public getIO(): SocketIOServer {
    return this.io;
  }
}
