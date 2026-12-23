import { Op, type Transaction } from 'sequelize';
import { UserSession } from '../../models/UserSession';
import type {
  CreateSessionInput,
  ISessionRepository,
  SessionRecord,
} from '../interfaces/ISessionRepository';

export class SequelizeSessionRepository implements ISessionRepository {
  private toRecord(model: UserSession): SessionRecord {
    return {
      id: model.id,
      userId: model.userId,
      expiresAt: model.expiresAt,
      revokedAt: model.revokedAt,
      createdAt: model.createdAt,
    };
  }

  public async create(input: CreateSessionInput, transaction?: unknown): Promise<SessionRecord> {
    const session = await UserSession.create(
      {
        id: input.id,
        userId: input.userId,
        expiresAt: input.expiresAt,
      },
      { transaction: transaction as Transaction | undefined }
    );
    return this.toRecord(session);
  }

  public async findById(id: string, transaction?: unknown): Promise<SessionRecord | null> {
    const session = await UserSession.findByPk(id, {
      transaction: transaction as Transaction | undefined,
    });
    return session ? this.toRecord(session) : null;
  }

  public async revokeById(
    id: string,
    revokedAt: Date,
    transaction?: unknown
  ): Promise<void> {
    await UserSession.update(
      { revokedAt },
      {
        where: { id, revokedAt: null },
        transaction: transaction as Transaction | undefined,
      }
    );
  }

  public async deleteExpiredOrRevoked(beforeDate: Date): Promise<number> {
    return UserSession.destroy({
      where: {
        [Op.or]: [
          { expiresAt: { [Op.lt]: beforeDate } },
          { revokedAt: { [Op.lt]: beforeDate } },
        ],
      },
    });
  }
}
