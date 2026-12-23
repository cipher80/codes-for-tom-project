import {
  AppError,
  BadRequestError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
} from '../errors/AppError';
import type { ISocketEmitter } from '../realtime/ISocketEmitter';
import type {
  ChatWithMembers,
  IChatRepository,
} from '../repositories/interfaces/IChatRepository';
import type {
  IMessageRepository,
  LastSeenRecord,
  MessageRecord,
  PaginatedMessages,
} from '../repositories/interfaces/IMessageRepository';

export class MessageService {
  constructor(
    private readonly chatRepository: IChatRepository,
    private readonly messageRepository: IMessageRepository,
    private readonly socketEmitter?: ISocketEmitter
  ) {}

  private async assertChatMember(chatId: string, userId: string): Promise<ChatWithMembers> {
    const chat = await this.chatRepository.findById(chatId);
    if (!chat) {
      throw new NotFoundError('Chat not found');
    }
    if (!chat.memberIds.includes(userId)) {
      throw new ForbiddenError('User is not a member of this chat');
    }
    return chat;
  }

  public async sendMessage(input: {
    requesterId: string;
    chatId: string;
    senderId: string;
    text: string;
  }): Promise<MessageRecord> {
    try {
      if (input.requesterId !== input.senderId) {
        throw new ForbiddenError('senderId must match authenticated user');
      }

      const chat = await this.assertChatMember(input.chatId, input.senderId);
      const message = await this.messageRepository.createMessage({
        chatId: input.chatId,
        senderId: input.senderId,
        text: input.text.trim(),
      });

      this.socketEmitter?.emitToChat(input.chatId, 'message:new', { message });
      this.socketEmitter?.emitToUsers(chat.memberIds, 'chat:updated', {
        chatId: input.chatId,
        lastMessage: message,
      });

      return message;
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[MessageService.sendMessage] Unexpected error:', error);
      throw new InternalServerError('Failed to send message');
    }
  }

  public async getMessages(input: {
    requesterId: string;
    chatId: string;
    limit: number;
    cursor?: string;
  }): Promise<PaginatedMessages> {
    try {
      await this.assertChatMember(input.chatId, input.requesterId);
      return await this.messageRepository.getMessages({
        chatId: input.chatId,
        limit: input.limit,
        cursor: input.cursor,
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[MessageService.getMessages] Unexpected error:', error);
      throw new InternalServerError('Failed to fetch messages');
    }
  }

  public async markMessageRead(input: {
    requesterId: string;
    chatId: string;
    messageId: string;
    userId: string;
  }): Promise<MessageRecord> {
    try {
      if (input.requesterId !== input.userId) {
        throw new ForbiddenError('userId must match authenticated user');
      }

      await this.assertChatMember(input.chatId, input.userId);

      const updatedMessage = await this.messageRepository.markMessageRead({
        chatId: input.chatId,
        messageId: input.messageId,
        userId: input.userId,
      });

      this.socketEmitter?.emitToChat(input.chatId, 'message:read', {
        chatId: input.chatId,
        messageId: input.messageId,
        userId: input.userId,
        readAt: updatedMessage.readBy[input.userId],
      });

      return updatedMessage;
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[MessageService.markMessageRead] Unexpected error:', error);
      throw new InternalServerError('Failed to mark message as read');
    }
  }

  public async updateLastSeen(input: {
    requesterId: string;
    chatId: string;
    userId: string;
    messageId: string;
  }): Promise<LastSeenRecord> {
    try {
      if (input.requesterId !== input.userId) {
        throw new ForbiddenError('userId must match authenticated user');
      }

      await this.assertChatMember(input.chatId, input.userId);

      const lastSeen = await this.messageRepository.updateLastSeen({
        chatId: input.chatId,
        userId: input.userId,
        messageId: input.messageId,
      });

      this.socketEmitter?.emitToChat(input.chatId, 'chat:lastseen', lastSeen);

      return lastSeen;
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[MessageService.updateLastSeen] Unexpected error:', error);
      throw new InternalServerError('Failed to update last seen message');
    }
  }

  public async editMessage(input: {
    requesterId: string;
    chatId: string;
    messageId: string;
    text: string;
  }): Promise<MessageRecord> {
    try {
      await this.assertChatMember(input.chatId, input.requesterId);

      const existing = await this.messageRepository.getMessageById(
        input.chatId,
        input.messageId
      );
      if (!existing) {
        throw new NotFoundError('Message not found in this chat');
      }
      if (existing.senderId !== input.requesterId) {
        throw new ForbiddenError('Only the message sender can edit this message');
      }
      if (existing.isDeleted) {
        throw new BadRequestError('Cannot edit a deleted message');
      }

      const updated = await this.messageRepository.editMessage({
        chatId: input.chatId,
        messageId: input.messageId,
        text: input.text.trim(),
      });

      this.socketEmitter?.emitToChat(input.chatId, 'message:updated', { message: updated });

      return updated;
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[MessageService.editMessage] Unexpected error:', error);
      throw new InternalServerError('Failed to edit message');
    }
  }

  public async deleteMessage(input: {
    requesterId: string;
    chatId: string;
    messageId: string;
  }): Promise<MessageRecord> {
    try {
      await this.assertChatMember(input.chatId, input.requesterId);

      const existing = await this.messageRepository.getMessageById(
        input.chatId,
        input.messageId
      );
      if (!existing) {
        throw new NotFoundError('Message not found in this chat');
      }
      if (existing.senderId !== input.requesterId) {
        throw new ForbiddenError('Only the message sender can delete this message');
      }

      const deleted = await this.messageRepository.softDeleteMessage({
        chatId: input.chatId,
        messageId: input.messageId,
      });

      this.socketEmitter?.emitToChat(input.chatId, 'message:deleted', { message: deleted });

      return deleted;
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[MessageService.deleteMessage] Unexpected error:', error);
      throw new InternalServerError('Failed to delete message');
    }
  }
}
