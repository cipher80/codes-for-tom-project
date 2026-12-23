import { v4 as uuidv4 } from 'uuid';
import { NotFoundError } from '../../src/errors/AppError';
import type { ISocketEmitter } from '../../src/realtime/ISocketEmitter';
import type {
  ChatMemberRecord,
  ChatWithMembers,
  CreateChatInput,
  IChatRepository,
  MemberRole,
} from '../../src/repositories/interfaces/IChatRepository';
import type {
  CreateMessageInput,
  GetMessagesInput,
  IMessageRepository,
  LastSeenRecord,
  MessageRecord,
  PaginatedMessages,
} from '../../src/repositories/interfaces/IMessageRepository';
import type {
  CreateSessionInput,
  ISessionRepository,
  SessionRecord,
} from '../../src/repositories/interfaces/ISessionRepository';
import type { ITransactionManager } from '../../src/repositories/interfaces/ITransactionManager';
import type {
  CreateUserInput,
  IUserRepository,
  PaginatedUsers,
  UserRecord,
} from '../../src/repositories/interfaces/IUserRepository';

export class InMemoryTransactionManager implements ITransactionManager {
  public commitCount = 0;
  public rollbackCount = 0;

  public async withTransaction<T>(work: (transaction: unknown) => Promise<T>): Promise<T> {
    const tx = { id: uuidv4() };
    try {
      const result = await work(tx);
      this.commitCount += 1;
      return result;
    } catch (error) {
      this.rollbackCount += 1;
      throw error;
    }
  }
}

export class InMemoryUserRepository implements IUserRepository {
  private readonly users = new Map<string, UserRecord>();

  public async findById(id: string): Promise<UserRecord | null> {
    return this.users.get(id) ?? null;
  }

  public async findByIds(ids: string[]): Promise<UserRecord[]> {
    return ids.map((id) => this.users.get(id)).filter((u): u is UserRecord => Boolean(u));
  }

  public async findByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.toLowerCase();
    for (const user of this.users.values()) {
      if (user.email === normalized) {
        return user;
      }
    }
    return null;
  }

  public async create(input: CreateUserInput): Promise<UserRecord> {
    const now = new Date();
    const record: UserRecord = {
      id: uuidv4(),
      name: input.name,
      email: input.email.toLowerCase(),
      passwordHash: input.passwordHash,
      createdAt: now,
      updatedAt: now,
    };
    this.users.set(record.id, record);
    return record;
  }

  public async listAll(
    excludeUserId?: string,
    pagination?: { limit: number; offset: number }
  ): Promise<PaginatedUsers> {
    const limit = pagination?.limit ?? 20;
    const offset = pagination?.offset ?? 0;
    const filtered = Array.from(this.users.values()).filter((u) => u.id !== excludeUserId);
    const sliced = filtered.slice(offset, offset + limit);

    return {
      users: sliced.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        createdAt: u.createdAt,
      })),
      total: filtered.length,
      limit,
      offset,
    };
  }
}

export class InMemorySessionRepository implements ISessionRepository {
  private readonly sessions = new Map<string, SessionRecord>();

  public async create(input: CreateSessionInput): Promise<SessionRecord> {
    const record: SessionRecord = {
      id: input.id,
      userId: input.userId,
      expiresAt: input.expiresAt,
      revokedAt: null,
      createdAt: new Date(),
    };
    this.sessions.set(record.id, record);
    return record;
  }

  public async findById(id: string): Promise<SessionRecord | null> {
    return this.sessions.get(id) ?? null;
  }

  public async revokeById(id: string, revokedAt: Date): Promise<void> {
    const session = this.sessions.get(id);
    if (session && session.revokedAt === null) {
      session.revokedAt = revokedAt;
    }
  }

  public async deleteExpiredOrRevoked(beforeDate: Date): Promise<number> {
    let deleted = 0;
    for (const [id, session] of this.sessions.entries()) {
      if (
        session.expiresAt < beforeDate ||
        (session.revokedAt !== null && session.revokedAt < beforeDate)
      ) {
        this.sessions.delete(id);
        deleted += 1;
      }
    }
    return deleted;
  }
}

export class InMemoryChatRepository implements IChatRepository {
  private readonly chats = new Map<string, ChatWithMembers>();
  private joinOrderCounter = 0;

  public async findById(chatId: string): Promise<ChatWithMembers | null> {
    const chat = this.chats.get(chatId);
    return chat ? structuredClone(chat) : null;
  }

  public async findDirectByKey(directKey: string): Promise<ChatWithMembers | null> {
    for (const chat of this.chats.values()) {
      if (chat.directKey === directKey) {
        return structuredClone(chat);
      }
    }
    return null;
  }

  public async createChatWithMembers(input: CreateChatInput): Promise<ChatWithMembers> {
    const now = new Date();
    const chatId = uuidv4();
    const members: ChatMemberRecord[] = input.members.map((m) => {
      this.joinOrderCounter += 1;
      return {
        id: uuidv4(),
        chatId,
        userId: m.userId,
        role: m.role,
        joinedAt: new Date(now.getTime() + this.joinOrderCounter),
      };
    });

    const chat: ChatWithMembers = {
      id: chatId,
      type: input.type,
      name: input.name,
      directKey: input.directKey,
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now,
      memberIds: members.map((m) => m.userId),
      members,
    };

    this.chats.set(chatId, chat);
    return structuredClone(chat);
  }

  public async deleteChatById(chatId: string): Promise<void> {
    this.chats.delete(chatId);
  }

  public async isMember(chatId: string, userId: string): Promise<boolean> {
    const chat = this.chats.get(chatId);
    return chat ? chat.memberIds.includes(userId) : false;
  }

  public async getMember(chatId: string, userId: string): Promise<ChatMemberRecord | null> {
    const chat = this.chats.get(chatId);
    const member = chat?.members.find((m) => m.userId === userId);
    return member ? structuredClone(member) : null;
  }

  public async addMembers(
    chatId: string,
    members: Array<{ userId: string; role: MemberRole }>
  ): Promise<ChatMemberRecord[]> {
    const chat = this.chats.get(chatId);
    if (!chat) return [];
    const now = new Date();
    const added: ChatMemberRecord[] = members.map((m) => {
      this.joinOrderCounter += 1;
      return {
        id: uuidv4(),
        chatId,
        userId: m.userId,
        role: m.role,
        joinedAt: new Date(now.getTime() + this.joinOrderCounter),
      };
    });
    chat.members.push(...added);
    chat.memberIds = chat.members.map((m) => m.userId);
    chat.updatedAt = now;
    return structuredClone(added);
  }

  public async updateMemberRole(
    chatId: string,
    userId: string,
    role: MemberRole
  ): Promise<void> {
    const chat = this.chats.get(chatId);
    if (!chat) return;
    const member = chat.members.find((m) => m.userId === userId);
    if (member) {
      member.role = role;
    }
  }

  public async removeMember(chatId: string, userId: string): Promise<boolean> {
    const chat = this.chats.get(chatId);
    if (!chat) return false;
    const before = chat.members.length;
    chat.members = chat.members.filter((m) => m.userId !== userId);
    chat.memberIds = chat.members.map((m) => m.userId);
    return chat.members.length < before;
  }

  public async listUserChats(userId: string): Promise<ChatWithMembers[]> {
    return Array.from(this.chats.values())
      .filter((c) => c.memberIds.includes(userId))
      .map((c) => structuredClone(c));
  }

  public async listUserChatIds(userId: string): Promise<string[]> {
    return Array.from(this.chats.values())
      .filter((c) => c.memberIds.includes(userId))
      .map((c) => c.id);
  }
}

export class InMemoryMessageRepository implements IMessageRepository {
  private readonly messages = new Map<string, MessageRecord[]>();
  private readonly lastSeen = new Map<string, Record<string, LastSeenRecord>>();
  private clockCounter = 0;
  public failNextEnsureChat = false;

  private nextIsoTimestamp(): string {
    this.clockCounter += 1;
    return new Date(1700000000000 + this.clockCounter * 1000).toISOString();
  }

  public async ensureChatDocument(chatId: string): Promise<void> {
    if (this.failNextEnsureChat) {
      this.failNextEnsureChat = false;
      throw new Error('Simulated Firestore failure');
    }
    if (!this.messages.has(chatId)) {
      this.messages.set(chatId, []);
    }
    if (!this.lastSeen.has(chatId)) {
      this.lastSeen.set(chatId, {});
    }
  }

  public async deleteChatDocument(chatId: string): Promise<void> {
    this.messages.delete(chatId);
    this.lastSeen.delete(chatId);
  }

  public async createMessage(input: CreateMessageInput): Promise<MessageRecord> {
    const list = this.messages.get(input.chatId) ?? [];
    const ts = this.nextIsoTimestamp();
    const record: MessageRecord = {
      id: uuidv4(),
      chatId: input.chatId,
      senderId: input.senderId,
      text: input.text,
      createdAt: ts,
      updatedAt: ts,
      isEdited: false,
      isDeleted: false,
      readBy: { [input.senderId]: ts },
    };
    list.push(record);
    this.messages.set(input.chatId, list);
    return structuredClone(record);
  }

  public async getMessages(input: GetMessagesInput): Promise<PaginatedMessages> {
    const list = [...(this.messages.get(input.chatId) ?? [])];
    const desc = list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    let startIndex = 0;
    if (input.cursor) {
      const idx = desc.findIndex((m) => m.id === input.cursor);
      if (idx === -1) {
        throw new NotFoundError('Pagination cursor message not found');
      }
      startIndex = idx + 1;
    }

    const slice = desc.slice(startIndex, startIndex + input.limit);
    const hasMore = startIndex + input.limit < desc.length;
    const nextCursor = hasMore && slice.length > 0 ? slice[slice.length - 1].id : null;

    return {
      messages: slice.reverse().map((m) => structuredClone(m)),
      nextCursor,
    };
  }

  public async getMessageById(chatId: string, messageId: string): Promise<MessageRecord | null> {
    const msg = (this.messages.get(chatId) ?? []).find((m) => m.id === messageId);
    return msg ? structuredClone(msg) : null;
  }

  public async markMessageRead(input: {
    chatId: string;
    messageId: string;
    userId: string;
  }): Promise<MessageRecord> {
    const msg = (this.messages.get(input.chatId) ?? []).find((m) => m.id === input.messageId);
    if (!msg) {
      throw new NotFoundError('Message not found in this chat');
    }
    if (!msg.readBy[input.userId]) {
      msg.readBy[input.userId] = this.nextIsoTimestamp();
    }
    return structuredClone(msg);
  }

  public async updateLastSeen(input: {
    chatId: string;
    userId: string;
    messageId: string;
  }): Promise<LastSeenRecord> {
    const list = this.messages.get(input.chatId) ?? [];
    const targetMsg = list.find((m) => m.id === input.messageId);
    if (!targetMsg) {
      throw new NotFoundError('Message not found in this chat');
    }

    const map = this.lastSeen.get(input.chatId) ?? {};
    const existing = map[input.userId];
    if (existing) {
      const existingMsg = list.find((m) => m.id === existing.messageId);
      if (existingMsg && Date.parse(existingMsg.createdAt) > Date.parse(targetMsg.createdAt)) {
        return structuredClone(existing);
      }
    }

    const record: LastSeenRecord = {
      chatId: input.chatId,
      userId: input.userId,
      messageId: input.messageId,
      seenAt: this.nextIsoTimestamp(),
    };
    map[input.userId] = record;
    this.lastSeen.set(input.chatId, map);
    return structuredClone(record);
  }

  public async editMessage(input: {
    chatId: string;
    messageId: string;
    text: string;
  }): Promise<MessageRecord> {
    const msg = (this.messages.get(input.chatId) ?? []).find((m) => m.id === input.messageId);
    if (!msg) {
      throw new NotFoundError('Message not found in this chat');
    }
    msg.text = input.text;
    msg.isEdited = true;
    msg.updatedAt = this.nextIsoTimestamp();
    return structuredClone(msg);
  }

  public async softDeleteMessage(input: {
    chatId: string;
    messageId: string;
  }): Promise<MessageRecord> {
    const msg = (this.messages.get(input.chatId) ?? []).find((m) => m.id === input.messageId);
    if (!msg) {
      throw new NotFoundError('Message not found in this chat');
    }
    msg.text = '';
    msg.isDeleted = true;
    msg.updatedAt = this.nextIsoTimestamp();
    return structuredClone(msg);
  }
}

export class SpySocketEmitter implements ISocketEmitter {
  public events: Array<{ target: string; event: string; payload: unknown }> = [];
  public joinedChats: Array<{ userIds: string[]; chatId: string }> = [];
  public leftChats: Array<{ userId: string; chatId: string }> = [];
  public disconnectedSessions: string[] = [];

  public emitToChat(chatId: string, event: string, payload: unknown): void {
    this.events.push({ target: `chat:${chatId}`, event, payload });
  }

  public emitToUser(userId: string, event: string, payload: unknown): void {
    this.events.push({ target: `user:${userId}`, event, payload });
  }

  public emitToUsers(userIds: string[], event: string, payload: unknown): void {
    for (const userId of userIds) {
      this.events.push({ target: `user:${userId}`, event, payload });
    }
  }

  public joinUsersToChat(userIds: string[], chatId: string): void {
    this.joinedChats.push({ userIds, chatId });
  }

  public leaveUserFromChat(userId: string, chatId: string): void {
    this.leftChats.push({ userId, chatId });
  }

  public disconnectSession(sessionId: string): void {
    this.disconnectedSessions.push(sessionId);
  }
}
