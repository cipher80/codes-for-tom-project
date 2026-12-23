export interface MessageRecord {
  id: string;
  chatId: string;
  senderId: string;
  text: string;
  createdAt: string;
  updatedAt: string;
  isEdited: boolean;
  isDeleted: boolean;
  readBy: Record<string, string>;
}

export interface LastSeenRecord {
  chatId: string;
  userId: string;
  messageId: string;
  seenAt: string;
}

export interface CreateMessageInput {
  chatId: string;
  senderId: string;
  text: string;
}

export interface GetMessagesInput {
  chatId: string;
  limit: number;
  cursor?: string;
}

export interface PaginatedMessages {
  messages: MessageRecord[];
  nextCursor: string | null;
}

export interface IMessageRepository {
  ensureChatDocument(chatId: string, type: 'direct' | 'group', memberIds: string[]): Promise<void>;
  deleteChatDocument(chatId: string): Promise<void>;
  createMessage(input: CreateMessageInput): Promise<MessageRecord>;
  getMessages(input: GetMessagesInput): Promise<PaginatedMessages>;
  getMessageById(chatId: string, messageId: string): Promise<MessageRecord | null>;
  markMessageRead(input: { chatId: string; messageId: string; userId: string }): Promise<MessageRecord>;
  updateLastSeen(input: {
    chatId: string;
    userId: string;
    messageId: string;
  }): Promise<LastSeenRecord>;
  editMessage(input: { chatId: string; messageId: string; text: string }): Promise<MessageRecord>;
  softDeleteMessage(input: { chatId: string; messageId: string }): Promise<MessageRecord>;
}
