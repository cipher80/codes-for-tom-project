import type { ChatType } from '../../models/Chat';
import type { ChatMemberRole } from '../../models/ChatMember';

export type ChatKind = ChatType;
export type MemberRole = ChatMemberRole;

export interface ChatMemberRecord {
  id: string;
  chatId: string;
  userId: string;
  role: MemberRole;
  joinedAt: Date;
}

export interface ChatWithMembers {
  id: string;
  type: ChatKind;
  name: string | null;
  directKey: string | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  memberIds: string[];
  members: ChatMemberRecord[];
}

export interface CreateChatInput {
  type: ChatKind;
  name: string | null;
  directKey: string | null;
  createdBy: string;
  members: Array<{ userId: string; role: MemberRole }>;
}

export interface IChatRepository {
  findById(chatId: string, transaction?: unknown): Promise<ChatWithMembers | null>;
  findDirectByKey(directKey: string, transaction?: unknown): Promise<ChatWithMembers | null>;
  createChatWithMembers(input: CreateChatInput, transaction?: unknown): Promise<ChatWithMembers>;
  deleteChatById(chatId: string, transaction?: unknown): Promise<void>;
  isMember(chatId: string, userId: string, transaction?: unknown): Promise<boolean>;
  getMember(chatId: string, userId: string, transaction?: unknown): Promise<ChatMemberRecord | null>;
  addMembers(
    chatId: string,
    members: Array<{ userId: string; role: MemberRole }>,
    transaction?: unknown
  ): Promise<ChatMemberRecord[]>;
  updateMemberRole(
    chatId: string,
    userId: string,
    role: MemberRole,
    transaction?: unknown
  ): Promise<void>;
  removeMember(chatId: string, userId: string, transaction?: unknown): Promise<boolean>;
  listUserChats(userId: string): Promise<ChatWithMembers[]>;
  listUserChatIds(userId: string): Promise<string[]>;
}
