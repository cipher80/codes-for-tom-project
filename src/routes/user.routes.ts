import { Router } from 'express';
import type { AuthController } from '../controllers/AuthController';
import type { ChatController } from '../controllers/ChatController';
import type { AuthMiddleware } from '../middlewares/authMiddleware';
import { validateRequest } from '../middlewares/validateMiddleware';
import { listUsersSchema } from '../validators/auth.validator';
import { listUserChatsSchema } from '../validators/chat.validator';

export function createUserRouter(
  authController: AuthController,
  chatController: ChatController,
  authMiddleware: AuthMiddleware
): Router {
  const router = Router();

  router.use(authMiddleware.authenticate);

  router.get('/', validateRequest(listUsersSchema), authController.listUsers);

  router.get(
    '/:userId/chats',
    validateRequest(listUserChatsSchema),
    chatController.listUserChats
  );

  return router;
}
