import { Router, type RequestHandler } from 'express';
import type { AuthController } from '../controllers/AuthController';
import type { ChatController } from '../controllers/ChatController';
import type { HealthController } from '../controllers/HealthController';
import type { MessageController } from '../controllers/MessageController';
import type { AuthMiddleware } from '../middlewares/authMiddleware';
import { createAuthRouter } from './auth.routes';
import { createChatRouter } from './chat.routes';
import { createUserRouter } from './user.routes';

export function createApiRouter(deps: {
  authController: AuthController;
  chatController: ChatController;
  messageController: MessageController;
  healthController: HealthController;
  authMiddleware: AuthMiddleware;
  authRateLimiter?: RequestHandler;
}): Router {
  const router = Router();

  router.get('/health', deps.healthController.check);

  router.use(
    '/auth',
    createAuthRouter(deps.authController, deps.authMiddleware, deps.authRateLimiter)
  );
  router.use(
    '/chat',
    createChatRouter(deps.chatController, deps.messageController, deps.authMiddleware)
  );
  router.use(
    '/user',
    createUserRouter(deps.authController, deps.chatController, deps.authMiddleware)
  );

  return router;
}
