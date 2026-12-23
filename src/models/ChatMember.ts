import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export type ChatMemberRole = 'admin' | 'member';

export interface ChatMemberAttributes {
  id: string;
  chatId: string;
  userId: string;
  role: ChatMemberRole;
  joinedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export type ChatMemberCreationAttributes = Optional<
  ChatMemberAttributes,
  'id' | 'role' | 'joinedAt' | 'createdAt' | 'updatedAt'
>;

export class ChatMember
  extends Model<ChatMemberAttributes, ChatMemberCreationAttributes>
  implements ChatMemberAttributes
{
  declare id: string;
  declare chatId: string;
  declare userId: string;
  declare role: ChatMemberRole;
  declare joinedAt: Date;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;

  public static initModel(sequelize: Sequelize): typeof ChatMember {
    ChatMember.init(
      {
        id: {
          type: DataTypes.UUID,
          defaultValue: DataTypes.UUIDV4,
          primaryKey: true,
        },
        chatId: {
          type: DataTypes.UUID,
          allowNull: false,
          field: 'chat_id',
        },
        userId: {
          type: DataTypes.UUID,
          allowNull: false,
          field: 'user_id',
        },
        role: {
          type: DataTypes.ENUM('admin', 'member'),
          allowNull: false,
          defaultValue: 'member',
        },
        joinedAt: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW,
          field: 'joined_at',
        },
      },
      {
        sequelize,
        tableName: 'chat_members',
        modelName: 'ChatMember',
        underscored: true,
        timestamps: true,
        indexes: [
          {
            unique: true,
            fields: ['chat_id', 'user_id'],
          },
          {
            fields: ['user_id'],
          },
        ],
      }
    );

    return ChatMember;
  }
}
