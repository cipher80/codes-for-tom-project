import { Op, type Transaction } from 'sequelize';
import { User } from '../../models/User';
import type {
  CreateUserInput,
  IUserRepository,
  PaginatedUsers,
  UserRecord,
} from '../interfaces/IUserRepository';

export class SequelizeUserRepository implements IUserRepository {
  private toRecord(model: User): UserRecord {
    return {
      id: model.id,
      name: model.name,
      email: model.email,
      passwordHash: model.passwordHash,
      createdAt: model.createdAt,
      updatedAt: model.updatedAt,
    };
  }

  public async findById(id: string, transaction?: unknown): Promise<UserRecord | null> {
    const user = await User.findByPk(id, {
      transaction: transaction as Transaction | undefined,
    });
    return user ? this.toRecord(user) : null;
  }

  public async findByIds(ids: string[], transaction?: unknown): Promise<UserRecord[]> {
    if (ids.length === 0) {
      return [];
    }
    const users = await User.findAll({
      where: { id: { [Op.in]: ids } },
      transaction: transaction as Transaction | undefined,
    });
    return users.map((u) => this.toRecord(u));
  }

  public async findByEmail(email: string, transaction?: unknown): Promise<UserRecord | null> {
    const user = await User.findOne({
      where: { email: email.toLowerCase() },
      transaction: transaction as Transaction | undefined,
    });
    return user ? this.toRecord(user) : null;
  }

  public async create(input: CreateUserInput, transaction?: unknown): Promise<UserRecord> {
    const user = await User.create(
      {
        name: input.name,
        email: input.email.toLowerCase(),
        passwordHash: input.passwordHash,
      },
      { transaction: transaction as Transaction | undefined }
    );
    return this.toRecord(user);
  }

  public async listAll(
    excludeUserId?: string,
    pagination?: { limit: number; offset: number }
  ): Promise<PaginatedUsers> {
    const limit = pagination?.limit ?? 20;
    const offset = pagination?.offset ?? 0;
    const where = excludeUserId ? { id: { [Op.ne]: excludeUserId } } : undefined;
    const { rows, count } = await User.findAndCountAll({
      where,
      attributes: ['id', 'name', 'email', 'createdAt'],
      order: [['createdAt', 'DESC']],
      limit,
      offset,
    });

    return {
      users: rows.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        createdAt: u.createdAt,
      })),
      total: count,
      limit,
      offset,
    };
  }
}
