import { Sequelize } from 'sequelize';
import { env } from './env';

export function createSequelizeInstance(): Sequelize {
  return new Sequelize(env.DB_NAME, env.DB_USER, env.DB_PASSWORD, {
    host: env.DB_HOST,
    port: env.DB_PORT,
    dialect: 'postgres',
    logging: env.DB_LOGGING ? (sql: string) => console.log(`[Sequelize] ${sql}`) : false,
    pool: {
      max: 10,
      min: 1,
      acquire: 30000,
      idle: 10000,
    },
  });
}

export class DatabaseConnection {
  constructor(private readonly sequelize: Sequelize) {}

  public getSequelize(): Sequelize {
    return this.sequelize;
  }

  public async connect(): Promise<void> {
    await this.sequelize.authenticate();
  }

  public async disconnect(): Promise<void> {
    await this.sequelize.close();
  }
}
