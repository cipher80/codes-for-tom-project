import type { Sequelize } from 'sequelize';
import { Chat } from './Chat';
import { ChatMember } from './ChatMember';
import { User } from './User';
import { UserSession } from './UserSession';

export function initModels(sequelize: Sequelize): void {
  User.initModel(sequelize);
  UserSession.initModel(sequelize);
  Chat.initModel(sequelize);
  ChatMember.initModel(sequelize);

  User.hasMany(UserSession, { foreignKey: 'userId', as: 'sessions', onDelete: 'CASCADE' });
  UserSession.belongsTo(User, { foreignKey: 'userId', as: 'user' });

  User.hasMany(Chat, { foreignKey: 'createdBy', as: 'createdChats' });
  Chat.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });

  Chat.hasMany(ChatMember, { foreignKey: 'chatId', as: 'members', onDelete: 'CASCADE' });
  ChatMember.belongsTo(Chat, { foreignKey: 'chatId', as: 'chat' });

  User.hasMany(ChatMember, { foreignKey: 'userId', as: 'chatMemberships', onDelete: 'CASCADE' });
  ChatMember.belongsTo(User, { foreignKey: 'userId', as: 'user' });
}

export { User, UserSession, Chat, ChatMember };
