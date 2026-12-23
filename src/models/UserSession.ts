import { DataTypes, Model, Optional, Sequelize } from 'sequelize';

export interface UserSessionAttributes {
  id: string;
  userId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export type UserSessionCreationAttributes = Optional<
  UserSessionAttributes,
  'revokedAt' | 'createdAt' | 'updatedAt'
>;

export class UserSession
  extends Model<UserSessionAttributes, UserSessionCreationAttributes>
  implements UserSessionAttributes
{
  declare id: string;
  declare userId: string;
  declare expiresAt: Date;
  declare revokedAt: Date | null;
  declare readonly createdAt: Date;
  declare readonly updatedAt: Date;

  public static initModel(sequelize: Sequelize): typeof UserSession {
    UserSession.init(
      {
        id: {
          type: DataTypes.UUID,
          defaultValue: DataTypes.UUIDV4,
          primaryKey: true,
        },
        userId: {
          type: DataTypes.UUID,
          allowNull: false,
          field: 'user_id',
        },
        expiresAt: {
          type: DataTypes.DATE,
          allowNull: false,
          field: 'expires_at',
        },
        revokedAt: {
          type: DataTypes.DATE,
          allowNull: true,
          defaultValue: null,
          field: 'revoked_at',
        },
      },
      {
        sequelize,
        tableName: 'user_sessions',
        modelName: 'UserSession',
        underscored: true,
        timestamps: true,
      }
    );

    return UserSession;
  }
}
