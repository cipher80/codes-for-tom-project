import { z } from 'zod';

export const createDirectChatSchema = z.object({
  body: z.object({
    userAId: z.string().uuid('userAId must be a valid UUID'),
    userBId: z.string().uuid('userBId must be a valid UUID'),
  }),
});

export const createGroupChatSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, 'Group name is required').max(120),
    memberIds: z
      .array(z.string().uuid('Each memberId must be a valid UUID'))
      .min(1, 'At least one additional memberId is required'),
  }),
});

export const addGroupMembersSchema = z.object({
  params: z.object({
    chatId: z.string().uuid('chatId must be a valid UUID'),
  }),
  body: z.object({
    memberIds: z
      .array(z.string().uuid('Each memberId must be a valid UUID'))
      .min(1, 'At least one memberId is required'),
  }),
});

export const removeGroupMemberSchema = z.object({
  params: z.object({
    chatId: z.string().uuid('chatId must be a valid UUID'),
    memberId: z.string().uuid('memberId must be a valid UUID'),
  }),
});

export const listUserChatsSchema = z.object({
  params: z.object({
    userId: z.string().uuid('userId must be a valid UUID'),
  }),
});
