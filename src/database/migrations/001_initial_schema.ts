import { DataTypes, type QueryInterface, type Transaction } from 'sequelize';

export interface Migration {
  name: string;
  up(queryInterface: QueryInterface, transaction: Transaction): Promise<void>;
  down(queryInterface: QueryInterface, transaction: Transaction): Promise<void>;
}

export const initialSchemaMigration: Migration = {
  name: '001_initial_schema',

  async up(queryInterface: QueryInterface, transaction: Transaction): Promise<void> {
    await queryInterface.createTable(
      'users',
      {
        id: {
          type: DataTypes.UUID,
          defaultValue: DataTypes.UUIDV4,
          primaryKey: true,
        },
        name: {
          type: DataTypes.STRING(100),
          allowNull: false,
        },
        email: {
          type: DataTypes.STRING(255),
          allowNull: false,
          unique: true,
        },
        password_hash: {
          type: DataTypes.STRING(255),
          allowNull: false,
        },
        created_at: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW,
        },
        updated_at: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW,
        },
      },
      { transaction }
    );

    await queryInterface.createTable(
      'user_sessions',
      {
        id: {
          type: DataTypes.UUID,
          defaultValue: DataTypes.UUIDV4,
          primaryKey: true,
        },
        user_id: {
          type: DataTypes.UUID,
          allowNull: false,
          references: { model: 'users', key: 'id' },
          onDelete: 'CASCADE',
        },
        expires_at: {
          type: DataTypes.DATE,
          allowNull: false,
        },
        revoked_at: {
          type: DataTypes.DATE,
          allowNull: true,
          defaultValue: null,
        },
        created_at: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW,
        },
        updated_at: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW,
        },
      },
      { transaction }
    );

    await queryInterface.addIndex('user_sessions', ['user_id'], {
      name: 'idx_user_sessions_user_id',
      transaction,
    });

    await queryInterface.createTable(
      'chats',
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
        direct_key: {
          type: DataTypes.STRING(100),
          allowNull: true,
          unique: true,
        },
        created_by: {
          type: DataTypes.UUID,
          allowNull: false,
          references: { model: 'users', key: 'id' },
          onDelete: 'RESTRICT',
        },
        created_at: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW,
        },
        updated_at: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW,
        },
      },
      { transaction }
    );

    await queryInterface.createTable(
      'chat_members',
      {
        id: {
          type: DataTypes.UUID,
          defaultValue: DataTypes.UUIDV4,
          primaryKey: true,
        },
        chat_id: {
          type: DataTypes.UUID,
          allowNull: false,
          references: { model: 'chats', key: 'id' },
          onDelete: 'CASCADE',
        },
        user_id: {
          type: DataTypes.UUID,
          allowNull: false,
          references: { model: 'users', key: 'id' },
          onDelete: 'CASCADE',
        },
        role: {
          type: DataTypes.ENUM('admin', 'member'),
          allowNull: false,
          defaultValue: 'member',
        },
        joined_at: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW,
        },
        created_at: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW,
        },
        updated_at: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW,
        },
      },
      { transaction }
    );

    await queryInterface.addIndex('chat_members', ['chat_id', 'user_id'], {
      unique: true,
      name: 'uq_chat_members_chat_user',
      transaction,
    });

    await queryInterface.addIndex('chat_members', ['user_id'], {
      name: 'idx_chat_members_user_id',
      transaction,
    });
  },

  async down(queryInterface: QueryInterface, transaction: Transaction): Promise<void> {
    await queryInterface.dropTable('chat_members', { transaction });
    await queryInterface.dropTable('chats', { transaction });
    await queryInterface.dropTable('user_sessions', { transaction });
    await queryInterface.dropTable('users', { transaction });
  },
};
