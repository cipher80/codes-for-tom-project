import { QueryTypes } from 'sequelize';
import { createSequelizeInstance, DatabaseConnection } from '../config/database';
import { initialSchemaMigration, type Migration } from './migrations/001_initial_schema';

const migrations: Migration[] = [initialSchemaMigration];

async function runMigrations(): Promise<void> {
  const sequelize = createSequelizeInstance();
  const db = new DatabaseConnection(sequelize);

  try {
    await db.connect();
    const queryInterface = sequelize.getQueryInterface();

    await sequelize.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name VARCHAR(255) PRIMARY KEY,
        executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const appliedRows = await sequelize.query<{ name: string }>(
      'SELECT name FROM schema_migrations',
      { type: QueryTypes.SELECT }
    );
    const appliedSet = new Set(appliedRows.map((r) => r.name));

    for (const migration of migrations) {
      if (appliedSet.has(migration.name)) {
        console.log(`[Migrate] Skipping already applied: ${migration.name}`);
        continue;
      }

      const transaction = await sequelize.transaction();
      try {
        console.log(`[Migrate] Applying ${migration.name}...`);
        await migration.up(queryInterface, transaction);
        await sequelize.query(
          'INSERT INTO schema_migrations (name, executed_at) VALUES (:name, NOW())',
          {
            replacements: { name: migration.name },
            transaction,
          }
        );
        await transaction.commit();
        console.log(`[Migrate] Applied ${migration.name}`);
      } catch (error) {
        await transaction.rollback();
        throw error;
      }
    }

    console.log('[Migrate] All migrations up to date.');
  } finally {
    await db.disconnect();
  }
}

runMigrations().catch((error) => {
  console.error('[Migrate] Migration failed:', error);
  process.exit(1);
});
