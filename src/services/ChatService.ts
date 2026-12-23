import { UniqueConstraintError } from 'sequelize';
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
} from '../errors/AppError';
import type { ISocketEmitter } from '../realtime/ISocketEmitter';
import type {
  ChatWithMembers,
  IChatRepository,
  MemberRole,
} from '../repositories/interfaces/IChatRepository';
import type { IMessageRepository } from '../repositories/interfaces/IMessageRepository';
import type { ITransactionManager } from '../repositories/interfaces/ITransactionManager';
import type { IUserRepository } from '../repositories/interfaces/IUserRepository';

export class ChatService {
  constructor(
    private readonly chatRepository: IChatRepository,
    private readonly userRepository: IUserRepository,
    private readonly messageRepository: IMessageRepository,
    private readonly transactionManager: ITransactionManager,
    private readonly socketEmitter?: ISocketEmitter
  ) {}

  private buildDirectKey(userAId: string, userBId: string): string {
    return [userAId, userBId].sort().join(':');
  }

  private async syncFirestoreWithCompensation(
    chat: ChatWithMembers,
    compensateDb: () => Promise<void>
  ): Promise<void> {
    try {
      await this.messageRepository.ensureChatDocument(chat.id, chat.type, chat.memberIds);
    } catch (firestoreError) {
      try {
        await compensateDb();
      } catch (compensationError) {
        console.error('[ChatService] Compensating rollback failed:', compensationError);
      }
      throw firestoreError;
    }
  }

  public async createOrGetDirectChat(input: {
    requesterId: string;
    userAId: string;
    userBId: string;
  }): Promise<{ chat: ChatWithMembers; created: boolean }> {
    try {
      if (input.userAId === input.userBId) {
        throw new BadRequestError('Cannot create a 1:1 chat with the same user');
      }

      if (input.requesterId !== input.userAId && input.requesterId !== input.userBId) {
        throw new ForbiddenError('Authenticated user must be one of the chat participants');
      }

      const directKey = this.buildDirectKey(input.userAId, input.userBId);

      try {
        const result = await this.transactionManager.withTransaction(async (tx) => {
          const users = await this.userRepository.findByIds([input.userAId, input.userBId], tx);
          if (users.length !== 2) {
            throw new NotFoundError('One or both users do not exist');
          }

          const existing = await this.chatRepository.findDirectByKey(directKey, tx);
          if (existing) {
            return { chat: existing, created: false };
          }

          const createdChat = await this.chatRepository.createChatWithMembers(
            {
              type: 'direct',
              name: null,
              directKey,
              createdBy: input.requesterId,
              members: [
                { userId: input.userAId, role: 'member' },
                { userId: input.userBId, role: 'member' },
              ],
            },
            tx
          );

          return { chat: createdChat, created: true };
        });

        if (result.created) {
          await this.syncFirestoreWithCompensation(result.chat, async () => {
            await this.transactionManager.withTransaction(async (tx) => {
              await this.chatRepository.deleteChatById(result.chat.id, tx);
            });
          });

          this.socketEmitter?.joinUsersToChat(result.chat.memberIds, result.chat.id);
          this.socketEmitter?.emitToUsers(result.chat.memberIds, 'chat:created', {
            chat: result.chat,
          });
        }

        return result;
      } catch (err) {
        if (err instanceof UniqueConstraintError) {
          const existing = await this.chatRepository.findDirectByKey(directKey);
          if (existing) {
            return { chat: existing, created: false };
          }
        }
        throw err;
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[ChatService.createOrGetDirectChat] Unexpected error:', error);
      throw new InternalServerError('Failed to create or retrieve 1:1 chat');
    }
  }

  public async createGroupChat(input: {
    requesterId: string;
    name: string;
    memberIds: string[];
  }): Promise<ChatWithMembers> {
    try {
      const uniqueMembers = Array.from(new Set([input.requesterId, ...input.memberIds]));
      if (uniqueMembers.length < 2) {
        throw new BadRequestError('Group chat requires at least 2 distinct members');
      }

      const chat = await this.transactionManager.withTransaction(async (tx) => {
        const users = await this.userRepository.findByIds(uniqueMembers, tx);
        if (users.length !== uniqueMembers.length) {
          throw new NotFoundError('One or more specified users do not exist');
        }

        return this.chatRepository.createChatWithMembers(
          {
            type: 'group',
            name: input.name.trim(),
            directKey: null,
            createdBy: input.requesterId,
            members: uniqueMembers.map((userId) => ({
              userId,
              role: userId === input.requesterId ? 'admin' : 'member',
            })),
          },
          tx
        );
      });

      await this.syncFirestoreWithCompensation(chat, async () => {
        await this.transactionManager.withTransaction(async (tx) => {
          await this.chatRepository.deleteChatById(chat.id, tx);
        });
      });

      this.socketEmitter?.joinUsersToChat(chat.memberIds, chat.id);
      this.socketEmitter?.emitToUsers(chat.memberIds, 'chat:created', { chat });

      return chat;
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[ChatService.createGroupChat] Unexpected error:', error);
      throw new InternalServerError('Failed to create group chat');
    }
  }

  public async addGroupMembers(input: {
    requesterId: string;
    chatId: string;
    memberIds: string[];
  }): Promise<ChatWithMembers> {
    try {
      const targetUserIds = Array.from(new Set(input.memberIds));
      if (targetUserIds.length === 0) {
        throw new BadRequestError('At least one memberId is required');
      }

      const { updatedChat, addedUserIds } = await this.transactionManager.withTransaction(
        async (tx) => {
          const chat = await this.chatRepository.findById(input.chatId, tx);
          if (!chat) {
            throw new NotFoundError('Chat not found');
          }
          if (chat.type !== 'group') {
            throw new BadRequestError('Cannot add members to a 1:1 direct chat');
          }

          const requesterMembership = chat.members.find((m) => m.userId === input.requesterId);
          if (!requesterMembership) {
            throw new ForbiddenError('You are not a member of this chat');
          }
          if (requesterMembership.role !== 'admin') {
            throw new ForbiddenError('Only group admins can add members');
          }

          const users = await this.userRepository.findByIds(targetUserIds, tx);
          if (users.length !== targetUserIds.length) {
            throw new NotFoundError('One or more specified users do not exist');
          }

          const existingIds = new Set(chat.memberIds);
          const toAdd = targetUserIds.filter((id) => !existingIds.has(id));
          if (toAdd.length === 0) {
            throw new ConflictError('All specified users are already members of this group');
          }

          await this.chatRepository.addMembers(
            input.chatId,
            toAdd.map((userId) => ({ userId, role: 'member' })),
            tx
          );

          const refreshed = await this.chatRepository.findById(input.chatId, tx);
          if (!refreshed) {
            throw new NotFoundError('Chat not found after update');
          }

          return { updatedChat: refreshed, addedUserIds: toAdd };
        }
      );

      await this.syncFirestoreWithCompensation(updatedChat, async () => {
        await this.transactionManager.withTransaction(async (tx) => {
          for (const uid of addedUserIds) {
            await this.chatRepository.removeMember(input.chatId, uid, tx);
          }
        });
      });

      this.socketEmitter?.joinUsersToChat(addedUserIds, updatedChat.id);
      this.socketEmitter?.emitToChat(updatedChat.id, 'chat:members_added', {
        chatId: updatedChat.id,
        addedUserIds,
        memberIds: updatedChat.memberIds,
      });
      this.socketEmitter?.emitToUsers(addedUserIds, 'chat:created', {
        chat: updatedChat,
      });

      return updatedChat;
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[ChatService.addGroupMembers] Unexpected error:', error);
      throw new InternalServerError('Failed to add group members');
    }
  }

  public async removeGroupMember(input: {
    requesterId: string;
    chatId: string;
    targetUserId: string;
  }): Promise<{ chat: ChatWithMembers | null; promotedAdminId: string | null; deletedGroup: boolean }> {
    try {
      const outcome = await this.transactionManager.withTransaction(async (tx) => {
        const chat = await this.chatRepository.findById(input.chatId, tx);
        if (!chat) {
          throw new NotFoundError('Chat not found');
        }
        if (chat.type !== 'group') {
          throw new BadRequestError('Cannot remove members from a 1:1 direct chat');
        }

        const requesterMembership = chat.members.find((m) => m.userId === input.requesterId);
        if (!requesterMembership) {
          throw new ForbiddenError('You are not a member of this chat');
        }

        const isSelfLeave = input.requesterId === input.targetUserId;
        if (!isSelfLeave && requesterMembership.role !== 'admin') {
          throw new ForbiddenError('Only group admins can remove other members');
        }

        const targetMembership = chat.members.find((m) => m.userId === input.targetUserId);
        if (!targetMembership) {
          throw new NotFoundError('Target user is not a member of this group');
        }

        await this.chatRepository.removeMember(input.chatId, input.targetUserId, tx);

        const refreshed = await this.chatRepository.findById(input.chatId, tx);
        if (!refreshed || refreshed.members.length === 0) {
          await this.chatRepository.deleteChatById(input.chatId, tx);
          return {
            chat: null,
            removedRole: targetMembership.role,
            promotedAdminId: null,
            deletedGroup: true,
            previousSnapshot: chat,
          };
        }

        let promotedAdminId: string | null = null;
        const hasRemainingAdmin = refreshed.members.some((m) => m.role === 'admin');
        if (!hasRemainingAdmin) {
          const nextAdmin = refreshed.members[0];
          await this.chatRepository.updateMemberRole(input.chatId, nextAdmin.userId, 'admin', tx);
          promotedAdminId = nextAdmin.userId;
        }

        const finalChat = promotedAdminId
          ? await this.chatRepository.findById(input.chatId, tx)
          : refreshed;

        return {
          chat: finalChat,
          removedRole: targetMembership.role,
          promotedAdminId,
          deletedGroup: false,
          previousSnapshot: chat,
        };
      });

      if (outcome.deletedGroup) {
        await this.messageRepository.deleteChatDocument(input.chatId);
        this.socketEmitter?.leaveUserFromChat(input.targetUserId, input.chatId);
        this.socketEmitter?.emitToUser(input.targetUserId, 'chat:member_removed', {
          chatId: input.chatId,
          removedUserId: input.targetUserId,
          memberIds: [],
          deletedGroup: true,
        });
        return { chat: null, promotedAdminId: null, deletedGroup: true };
      }

      const updatedChat = outcome.chat!;
      await this.syncFirestoreWithCompensation(updatedChat, async () => {
        await this.transactionManager.withTransaction(async (tx) => {
          await this.chatRepository.addMembers(
            input.chatId,
            [{ userId: input.targetUserId, role: outcome.removedRole as MemberRole }],
            tx
          );
          if (outcome.promotedAdminId) {
            await this.chatRepository.updateMemberRole(
              input.chatId,
              outcome.promotedAdminId,
              'member',
              tx
            );
          }
        });
      });

      this.socketEmitter?.leaveUserFromChat(input.targetUserId, input.chatId);
      this.socketEmitter?.emitToChat(input.chatId, 'chat:member_removed', {
        chatId: input.chatId,
        removedUserId: input.targetUserId,
        memberIds: updatedChat.memberIds,
        promotedAdminId: outcome.promotedAdminId,
      });
      this.socketEmitter?.emitToUser(input.targetUserId, 'chat:member_removed', {
        chatId: input.chatId,
        removedUserId: input.targetUserId,
        memberIds: updatedChat.memberIds,
      });

      if (outcome.promotedAdminId) {
        this.socketEmitter?.emitToChat(input.chatId, 'chat:admin_transferred', {
          chatId: input.chatId,
          newAdminId: outcome.promotedAdminId,
        });
      }

      return {
        chat: updatedChat,
        promotedAdminId: outcome.promotedAdminId,
        deletedGroup: false,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[ChatService.removeGroupMember] Unexpected error:', error);
      throw new InternalServerError('Failed to remove group member');
    }
  }

  public async listUserChats(input: {
    requesterId: string;
    targetUserId: string;
  }): Promise<ChatWithMembers[]> {
    try {
      if (input.requesterId !== input.targetUserId) {
        throw new ForbiddenError('You can only list your own chats');
      }

      const user = await this.userRepository.findById(input.targetUserId);
      if (!user) {
        throw new NotFoundError('User not found');
      }

      return await this.chatRepository.listUserChats(input.targetUserId);
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[ChatService.listUserChats] Unexpected error:', error);
      throw new InternalServerError('Failed to list user chats');
    }
  }
}
