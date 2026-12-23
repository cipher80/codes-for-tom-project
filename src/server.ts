import http from 'node:http';
import { createAppWithServices } from './app';
import { createSequelizeInstance, DatabaseConnection } from './config/database';
import { env } from './config/env';
import { FirebaseClient } from './config/firebase';
import { initModels } from './models';
import { SocketServer } from './realtime/SocketServer';
import { FirestoreMessageRepository } from './repositories/firestore/FirestoreMessageRepository';
import { SequelizeChatRepository } from './repositories/postgres/SequelizeChatRepository';
import { SequelizeSessionRepository } from './repositories/postgres/SequelizeSessionRepository';
import { SequelizeTransactionManager } from './repositories/postgres/SequelizeTransactionManager';
import { SequelizeUserRepository } from './repositories/postgres/SequelizeUserRepository';

async function bootstrap(): Promise<void> {
  const sequelize = createSequelizeInstance();
  initModels(sequelize);

  const dbConnection = new DatabaseConnection(sequelize);
  await dbConnection.connect();
  console.log('[Database] Connected to PostgreSQL');

  const firebaseClient = new FirebaseClient();
  const firestore = firebaseClient.getFirestore();
  console.log(
    `[Firebase] Initialized Firestore (collection prefix: ${firebaseClient.getChatsCollectionName()})`
  );

  const userRepository = new SequelizeUserRepository();
  const sessionRepository = new SequelizeSessionRepository();
  const chatRepository = new SequelizeChatRepository();
  const transactionManager = new SequelizeTransactionManager(sequelize);
  const messageRepository = new FirestoreMessageRepository(
    firestore,
    firebaseClient.getChatsCollectionName()
  );

  let app: ReturnType<typeof createAppWithServices>['app'];
  const httpServer = http.createServer((req, res) => app(req, res));

  const socketServer = new SocketServer(httpServer, chatRepository, sessionRepository);
  if (env.REDIS_URL) {
    await socketServer.enableRedisAdapter(env.REDIS_URL);
  }

  const created = createAppWithServices({
    userRepository,
    sessionRepository,
    chatRepository,
    messageRepository,
    transactionManager,
    socketEmitter: socketServer,
    healthProbe: {
      checkPostgres: async () => {
        await sequelize.authenticate();
        return true;
      },
      checkFirestore: async () => {
        await firestore.collection(firebaseClient.getChatsCollectionName()).limit(1).get();
        return true;
      },
    },
  });
  app = created.app;

  const sessionCleanupInterval = setInterval(() => {
    void created.authService.cleanupExpiredSessions().catch((err) => {
      console.error('[SessionCleanup] Error:', err);
    });
  }, 60 * 60 * 1000);
  sessionCleanupInterval.unref();

  httpServer.listen(env.PORT, () => {
    console.log(`[Server] Listening on http://localhost:${env.PORT}`);
  });

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[Server] Received ${signal}, shutting down gracefully...`);
    clearInterval(sessionCleanupInterval);
    await socketServer.close();
    httpServer.close(async () => {
      await dbConnection.disconnect();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((error) => {
  console.error('[Bootstrap] Failed to start server:', error);
  process.exit(1);
});
