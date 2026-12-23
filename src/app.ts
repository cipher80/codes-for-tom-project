import cors from 'cors';
import express, { type Application } from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { AuthController } from './controllers/AuthController';
import { ChatController } from './controllers/ChatController';
import { HealthController, type HealthProbe } from './controllers/HealthController';
import { MessageController } from './controllers/MessageController';
import { AuthMiddleware } from './middlewares/authMiddleware';
import { errorMiddleware, notFoundHandler } from './middlewares/errorMiddleware';
import {
  createApiRateLimiter,
  createAuthRateLimiter,
} from './middlewares/rateLimitMiddleware';
import type { ISocketEmitter } from './realtime/ISocketEmitter';
import type { IChatRepository } from './repositories/interfaces/IChatRepository';
import type { IMessageRepository } from './repositories/interfaces/IMessageRepository';
import type { ISessionRepository } from './repositories/interfaces/ISessionRepository';
import type { ITransactionManager } from './repositories/interfaces/ITransactionManager';
import type { IUserRepository } from './repositories/interfaces/IUserRepository';
import { createApiRouter } from './routes';
import { AuthService } from './services/AuthService';
import { ChatService } from './services/ChatService';
import { MessageService } from './services/MessageService';

export interface AppDependencies {
  userRepository: IUserRepository;
  sessionRepository: ISessionRepository;
  chatRepository: IChatRepository;
  messageRepository: IMessageRepository;
  transactionManager: ITransactionManager;
  socketEmitter?: ISocketEmitter;
  healthProbe?: HealthProbe;
  enableRateLimiting?: boolean;
}

export interface CreatedApp {
  app: Application;
  authService: AuthService;
}

export function createAppWithServices(deps: AppDependencies): CreatedApp {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN === '*' ? '*' : env.CORS_ORIGIN.split(','),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  const useRateLimiting = deps.enableRateLimiting ?? env.NODE_ENV !== 'test';
  if (useRateLimiting) {
    app.use(createApiRateLimiter());
  }

  const authService = new AuthService(
    deps.userRepository,
    deps.sessionRepository,
    deps.transactionManager,
    deps.socketEmitter
  );
  const chatService = new ChatService(
    deps.chatRepository,
    deps.userRepository,
    deps.messageRepository,
    deps.transactionManager,
    deps.socketEmitter
  );
  const messageService = new MessageService(
    deps.chatRepository,
    deps.messageRepository,
    deps.socketEmitter
  );

  const authController = new AuthController(authService);
  const chatController = new ChatController(chatService);
  const messageController = new MessageController(messageService);
  const healthController = new HealthController(deps.healthProbe);
  const authMiddleware = new AuthMiddleware(deps.sessionRepository, deps.userRepository);

  app.use(
    '/',
    createApiRouter({
      authController,
      chatController,
      messageController,
      healthController,
      authMiddleware,
      authRateLimiter: useRateLimiting ? createAuthRateLimiter() : undefined,
    })
  );

  app.use(notFoundHandler);
  app.use(errorMiddleware);

  return { app, authService };
}

export function createApp(deps: AppDependencies): Application {
  return createAppWithServices(deps).app;
}
