import { z } from 'zod';

export const sendMessageSchema = z.object({
  params: z.object({
    chatId: z.string().uuid('chatId must be a valid UUID'),
  }),
  body: z.object({
    senderId: z.string().uuid('senderId must be a valid UUID'),
    text: z.string().trim().min(1, 'Message text cannot be empty').max(5000),
  }),
});

export const getMessagesSchema = z.object({
  params: z.object({
    chatId: z.string().uuid('chatId must be a valid UUID'),
  }),
  query: z.object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().uuid('cursor must be a valid message UUID').optional(),
  }),
});

export const markMessageReadSchema = z.object({
  params: z.object({
    chatId: z.string().uuid('chatId must be a valid UUID'),
    messageId: z.string().uuid('messageId must be a valid UUID'),
  }),
  body: z.object({
    userId: z.string().uuid('userId must be a valid UUID'),
  }),
});

export const updateLastSeenSchema = z.object({
  params: z.object({
    chatId: z.string().uuid('chatId must be a valid UUID'),
  }),
  body: z.object({
    userId: z.string().uuid('userId must be a valid UUID'),
    messageId: z.string().uuid('messageId must be a valid UUID'),
  }),
});

export const editMessageSchema = z.object({
  params: z.object({
    chatId: z.string().uuid('chatId must be a valid UUID'),
    messageId: z.string().uuid('messageId must be a valid UUID'),
  }),
  body: z.object({
    text: z.string().trim().min(1, 'Message text cannot be empty').max(5000),
  }),
});

export const deleteMessageSchema = z.object({
  params: z.object({
    chatId: z.string().uuid('chatId must be a valid UUID'),
    messageId: z.string().uuid('messageId must be a valid UUID'),
  }),
});
