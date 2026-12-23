import type { Application } from 'express';
import request from 'supertest';

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-16-chars';
process.env.FIREBASE_PROJECT_ID = 'test-project';
process.env.FIREBASE_CLIENT_EMAIL = 'test@test-project.iam.gserviceaccount.com';
process.env.FIREBASE_PRIVATE_KEY = '-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----\n';

import { createAppWithServices } from '../../src/app';
import type { HealthProbe } from '../../src/controllers/HealthController';
import type { AuthService } from '../../src/services/AuthService';
import {
  InMemoryChatRepository,
  InMemoryMessageRepository,
  InMemorySessionRepository,
  InMemoryTransactionManager,
  InMemoryUserRepository,
  SpySocketEmitter,
} from './inMemoryStores';

export interface TestContext {
  app: Application;
  authService: AuthService;
  userRepo: InMemoryUserRepository;
  sessionRepo: InMemorySessionRepository;
  chatRepo: InMemoryChatRepository;
  messageRepo: InMemoryMessageRepository;
  txManager: InMemoryTransactionManager;
  socketSpy: SpySocketEmitter;
  healthState: { postgres: boolean; firestore: boolean };
}

export function createTestContext(options?: { enableRateLimiting?: boolean }): TestContext {
  const userRepo = new InMemoryUserRepository();
  const sessionRepo = new InMemorySessionRepository();
  const chatRepo = new InMemoryChatRepository();
  const messageRepo = new InMemoryMessageRepository();
  const txManager = new InMemoryTransactionManager();
  const socketSpy = new SpySocketEmitter();
  const healthState = { postgres: true, firestore: true };

  const healthProbe: HealthProbe = {
    checkPostgres: async () => healthState.postgres,
    checkFirestore: async () => healthState.firestore,
  };

  const { app, authService } = createAppWithServices({
    userRepository: userRepo,
    sessionRepository: sessionRepo,
    chatRepository: chatRepo,
    messageRepository: messageRepo,
    transactionManager: txManager,
    socketEmitter: socketSpy,
    healthProbe,
    enableRateLimiting: options?.enableRateLimiting ?? false,
  });

  return {
    app,
    authService,
    userRepo,
    sessionRepo,
    chatRepo,
    messageRepo,
    txManager,
    socketSpy,
    healthState,
  };
}

export async function signupTestUser(
  app: Application,
  name: string,
  email: string,
  password = 'Password123!'
): Promise<{ user: { id: string; name: string; email: string }; token: string }> {
  const res = await request(app).post('/auth/signup').send({ name, email, password });
  return {
    user: res.body.data.user as { id: string; name: string; email: string },
    token: res.body.data.token as string,
  };
}
