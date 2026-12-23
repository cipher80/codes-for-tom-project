import { Router } from 'express';
import type { ChatController } from '../controllers/ChatController';
import type { MessageController } from '../controllers/MessageController';
import type { AuthMiddleware } from '../middlewares/authMiddleware';
import { validateRequest } from '../middlewares/validateMiddleware';
import {
  addGroupMembersSchema,
  createDirectChatSchema,
  createGroupChatSchema,
  removeGroupMemberSchema,
} from '../validators/chat.validator';
import {
  deleteMessageSchema,
  editMessageSchema,
  getMessagesSchema,
  markMessageReadSchema,
  sendMessageSchema,
  updateLastSeenSchema,
} from '../validators/message.validator';

export function createChatRouter(
  chatController: ChatController,
  messageController: MessageController,
  authMiddleware: AuthMiddleware
): Router {
  const router = Router();

  router.use(authMiddleware.authenticate);

  router.post('/create', validateRequest(createDirectChatSchema), chatController.createOrGetChat);

  router.post('/group', validateRequest(createGroupChatSchema), chatController.createGroupChat);
  router.post(
    '/:chatId/members',
    validateRequest(addGroupMembersSchema),
    chatController.addGroupMembers
  );
  router.delete(
    '/:chatId/members/:memberId',
    validateRequest(removeGroupMemberSchema),
    chatController.removeGroupMember
  );

  router.post(
    '/:chatId/message/send',
    validateRequest(sendMessageSchema),
    messageController.sendMessage
  );

  router.get(
    '/:chatId/messages',
    validateRequest(getMessagesSchema),
    messageController.getMessages
  );

  router.post(
    '/:chatId/message/:messageId/read',
    validateRequest(markMessageReadSchema),
    messageController.markMessageRead
  );

  router.post(
    '/:chatId/lastseen',
    validateRequest(updateLastSeenSchema),
    messageController.updateLastSeen
  );

  router.patch(
    '/:chatId/message/:messageId',
    validateRequest(editMessageSchema),
    messageController.editMessage
  );
  router.delete(
    '/:chatId/message/:messageId',
    validateRequest(deleteMessageSchema),
    messageController.deleteMessage
  );

  return router;
}
