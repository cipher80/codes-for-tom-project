import { Op, type Transaction } from 'sequelize';
import { Chat } from '../../models/Chat';
import { ChatMember } from '../../models/ChatMember';
import type {
  ChatMemberRecord,
  ChatWithMembers,
  CreateChatInput,
  IChatRepository,
  MemberRole,
} from '../interfaces/IChatRepository';

type ChatModelWithMembers = Chat & { members?: ChatMember[] };

export class SequelizeChatRepository implements IChatRepository {
  private toMemberRecord(member: ChatMember): ChatMemberRecord {
    return {
      id: member.id,
      chatId: member.chatId,
      userId: member.userId,
      role: member.role,
      joinedAt: member.joinedAt,
    };
  }

  private toChatWithMembers(chat: ChatModelWithMembers): ChatWithMembers {
    const members = (chat.members ?? [])
      .map((m) => this.toMemberRecord(m))
      .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime());
    return {
      id: chat.id,
      type: chat.type,
      name: chat.name,
      directKey: chat.directKey,
      createdBy: chat.createdBy,
      createdAt: chat.createdAt,
      updatedAt: chat.updatedAt,
      memberIds: members.map((m) => m.userId),
      members,
    };
  }

  public async findById(chatId: string, transaction?: unknown): Promise<ChatWithMembers | null> {
    const chat = (await Chat.findByPk(chatId, {
      include: [{ model: ChatMember, as: 'members' }],
      transaction: transaction as Transaction | undefined,
    })) as ChatModelWithMembers | null;
    return chat ? this.toChatWithMembers(chat) : null;
  }

  public async findDirectByKey(
    directKey: string,
    transaction?: unknown
  ): Promise<ChatWithMembers | null> {
    const chat = (await Chat.findOne({
      where: { directKey },
      include: [{ model: ChatMember, as: 'members' }],
      transaction: transaction as Transaction | undefined,
    })) as ChatModelWithMembers | null;
    return chat ? this.toChatWithMembers(chat) : null;
  }

  public async createChatWithMembers(
    input: CreateChatInput,
    transaction?: unknown
  ): Promise<ChatWithMembers> {
    const tx = transaction as Transaction | undefined;
    const chat = await Chat.create(
      {
        type: input.type,
        name: input.name,
        directKey: input.directKey,
        createdBy: input.createdBy,
      },
      { transaction: tx }
    );

    const createdMembers = await ChatMember.bulkCreate(
      input.members.map((m) => ({
        chatId: chat.id,
        userId: m.userId,
        role: m.role,
      })),
      { transaction: tx, returning: true }
    );

    const memberRecords = createdMembers.map((m) => this.toMemberRecord(m));
    return {
      id: chat.id,
      type: chat.type,
      name: chat.name,
      directKey: chat.directKey,
      createdBy: chat.createdBy,
      createdAt: chat.createdAt,
      updatedAt: chat.updatedAt,
      memberIds: memberRecords.map((m) => m.userId),
      members: memberRecords,
    };
  }

  public async deleteChatById(chatId: string, transaction?: unknown): Promise<void> {
    await Chat.destroy({
      where: { id: chatId },
      transaction: transaction as Transaction | undefined,
    });
  }

  public async isMember(
    chatId: string,
    userId: string,
    transaction?: unknown
  ): Promise<boolean> {
    const count = await ChatMember.count({
      where: { chatId, userId },
      transaction: transaction as Transaction | undefined,
    });
    return count > 0;
  }

  public async getMember(
    chatId: string,
    userId: string,
    transaction?: unknown
  ): Promise<ChatMemberRecord | null> {
    const member = await ChatMember.findOne({
      where: { chatId, userId },
      transaction: transaction as Transaction | undefined,
    });
    return member ? this.toMemberRecord(member) : null;
  }

  public async addMembers(
    chatId: string,
    members: Array<{ userId: string; role: MemberRole }>,
    transaction?: unknown
  ): Promise<ChatMemberRecord[]> {
    if (members.length === 0) {
      return [];
    }
    const created = await ChatMember.bulkCreate(
      members.map((m) => ({
        chatId,
        userId: m.userId,
        role: m.role,
      })),
      { transaction: transaction as Transaction | undefined, returning: true }
    );
    return created.map((m) => this.toMemberRecord(m));
  }

  public async updateMemberRole(
    chatId: string,
    userId: string,
    role: MemberRole,
    transaction?: unknown
  ): Promise<void> {
    await ChatMember.update(
      { role },
      {
        where: { chatId, userId },
        transaction: transaction as Transaction | undefined,
      }
    );
  }

  public async removeMember(
    chatId: string,
    userId: string,
    transaction?: unknown
  ): Promise<boolean> {
    const deleted = await ChatMember.destroy({
      where: { chatId, userId },
      transaction: transaction as Transaction | undefined,
    });
    return deleted > 0;
  }

  public async listUserChats(userId: string): Promise<ChatWithMembers[]> {
    const memberships = await ChatMember.findAll({
      where: { userId },
      attributes: ['chatId'],
    });
    const chatIds = memberships.map((m) => m.chatId);
    if (chatIds.length === 0) {
      return [];
    }

    const chats = (await Chat.findAll({
      where: { id: { [Op.in]: chatIds } },
      include: [{ model: ChatMember, as: 'members' }],
      order: [['updatedAt', 'DESC']],
    })) as ChatModelWithMembers[];

    return chats.map((c) => this.toChatWithMembers(c));
  }

  public async listUserChatIds(userId: string): Promise<string[]> {
    const memberships = await ChatMember.findAll({
      where: { userId },
      attributes: ['chatId'],
    });
    return memberships.map((m) => m.chatId);
  }
}
