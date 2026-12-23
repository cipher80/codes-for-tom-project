import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export type ChatType = 'direct' | 'group';

export interface ChatAttributes {
  id: string;
  type: ChatType;
  name: string | null;
  directKey: string | null;
  createdBy: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export type ChatCreationAttributes = Optional<
  ChatAttributes,
  'id' | 'name' | 'directKey' | 'createdAt' | 'updatedAt'
>;

export class Chat extends Model<ChatAttributes, ChatCreationAttributes> implements ChatAttributes {
  declare id: string;
  declare type: ChatType;
  declare name: string | null;
  declare directKey: string | null;
  declare createdBy: string;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;

  public static initModel(sequelize: Sequelize): typeof Chat {
    Chat.init(
      {
        id: {
          type: DataTypes.UUID,
          defaultValue: DataTypes.UUIDV4,
          primaryKey: true,
        },
        type: {
          type: DataTypes.ENUM('direct', 'group'),
          allowNull: false,
          defaultValue: 'direct',
        },
        name: {
          type: DataTypes.STRING(120),
          allowNull: true,
          defaultValue: null,
        },
        directKey: {
          type: DataTypes.STRING(100),
          allowNull: true,
          unique: true,
          field: 'direct_key',
        },
        createdBy: {
          type: DataTypes.UUID,
          allowNull: false,
          field: 'created_by',
        },
      },
      {
        sequelize,
        tableName: 'chats',
        modelName: 'Chat',
        underscored: true,
        timestamps: true,
      }
    );

    return Chat;
  }
}
