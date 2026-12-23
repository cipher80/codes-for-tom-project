import type { Sequelize, Transaction } from 'sequelize';
import type { ITransactionManager } from '../interfaces/ITransactionManager';

export class SequelizeTransactionManager implements ITransactionManager {
  constructor(private readonly sequelize: Sequelize) {}

  public async withTransaction<T>(work: (transaction: Transaction) => Promise<T>): Promise<T> {
    const transaction = await this.sequelize.transaction();
    try {
      const result = await work(transaction);
      await transaction.commit();
      return result;
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
}
