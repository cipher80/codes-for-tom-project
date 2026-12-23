import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { io as ioc, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

process.env.JWT_SECRET = 'test-jwt-secret-key-at-least-16-chars';
process.env.FIREBASE_PROJECT_ID = 'test-project';
process.env.FIREBASE_CLIENT_EMAIL = 'test@test-project.iam.gserviceaccount.com';
process.env.FIREBASE_PRIVATE_KEY = '-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----\n';

import { createApp } from '../src/app';
import { SocketServer } from '../src/realtime/SocketServer';
import {
  InMemoryChatRepository,
  InMemoryMessageRepository,
  InMemorySessionRepository,
  InMemoryTransactionManager,
  InMemoryUserRepository,
} from './helpers/inMemoryStores';

function waitForEvent<T>(socket: ClientSocket, event: string, timeoutMs = 3000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), timeoutMs);
    socket.once(event, (data: T) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

describe('Real-time Socket.IO Integration', () => {
  let httpServer: http.Server;
  let socketServer: SocketServer;
  let baseUrl: string;
  let clients: ClientSocket[] = [];

  beforeEach(async () => {
    const userRepo = new InMemoryUserRepository();
    const sessionRepo = new InMemorySessionRepository();
    const chatRepo = new InMemoryChatRepository();
    const messageRepo = new InMemoryMessageRepository();
    const txManager = new InMemoryTransactionManager();

    let app: ReturnType<typeof createApp>;
    httpServer = http.createServer((req, res) => app(req, res));
    socketServer = new SocketServer(httpServer, chatRepo, sessionRepo);

    app = createApp({
      userRepository: userRepo,
      sessionRepository: sessionRepo,
      chatRepository: chatRepo,
      messageRepository: messageRepo,
      transactionManager: txManager,
      socketEmitter: socketServer,
    });

    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    for (const c of clients) {
      c.disconnect();
    }
    clients = [];
    await new Promise<void>((resolve) => {
      socketServer.getIO().close(() => resolve());
    });
  });

  it('rejects unauthenticated sockets and delivers real-time chat, message, read, and lastseen events', async () => {
    const unauthSocket = ioc(baseUrl, { autoConnect: false, reconnection: false });
    clients.push(unauthSocket);
    const connectErr = await new Promise<Error>((resolve) => {
      unauthSocket.on('connect_error', resolve);
      unauthSocket.connect();
    });
    expect(connectErr.message).toContain('Authentication token');

    const aliceSignup = await request(baseUrl).post('/auth/signup').send({
      name: 'Alice',
      email: 'alice@rt.com',
      password: 'Password123!',
    });
    const bobSignup = await request(baseUrl).post('/auth/signup').send({
      name: 'Bob',
      email: 'bob@rt.com',
      password: 'Password123!',
    });

    const aliceId = aliceSignup.body.data.user.id as string;
    const aliceToken = aliceSignup.body.data.token as string;
    const bobId = bobSignup.body.data.user.id as string;
    const bobToken = bobSignup.body.data.token as string;

    const aliceSocket = ioc(baseUrl, { auth: { token: aliceToken }, reconnection: false });
    const bobSocket = ioc(baseUrl, { auth: { token: bobToken }, reconnection: false });
    clients.push(aliceSocket, bobSocket);

    await Promise.all([
      waitForEvent(aliceSocket, 'socket:ready'),
      waitForEvent(bobSocket, 'socket:ready'),
    ]);

    const bobChatCreatedPromise = waitForEvent<{ chat: { id: string } }>(bobSocket, 'chat:created');
    const chatRes = await request(baseUrl)
      .post('/chat/create')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ userAId: aliceId, userBId: bobId });
    expect(chatRes.status).toBe(201);
    const chatId = chatRes.body.chatId as string;
    const bobChatCreated = await bobChatCreatedPromise;
    expect(bobChatCreated.chat.id).toBe(chatId);

    const bobMsgPromise = waitForEvent<{ message: { id: string; text: string } }>(
      bobSocket,
      'message:new'
    );
    const msgRes = await request(baseUrl)
      .post(`/chat/${chatId}/message/send`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ senderId: aliceId, text: 'Real-time hello!' });
    expect(msgRes.status).toBe(201);
    const messageId = msgRes.body.data.message.id as string;
    const receivedMsg = await bobMsgPromise;
    expect(receivedMsg.message.text).toBe('Real-time hello!');

    const aliceReadPromise = waitForEvent<{ messageId: string; userId: string }>(
      aliceSocket,
      'message:read'
    );
    await request(baseUrl)
      .post(`/chat/${chatId}/message/${messageId}/read`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ userId: bobId });
    const readEvt = await aliceReadPromise;
    expect(readEvt.messageId).toBe(messageId);
    expect(readEvt.userId).toBe(bobId);

    const aliceLastSeenPromise = waitForEvent<{ messageId: string; userId: string }>(
      aliceSocket,
      'chat:lastseen'
    );
    await request(baseUrl)
      .post(`/chat/${chatId}/lastseen`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ userId: bobId, messageId });
    const lastSeenEvt = await aliceLastSeenPromise;
    expect(lastSeenEvt.messageId).toBe(messageId);
    expect(lastSeenEvt.userId).toBe(bobId);

    const bobEditedPromise = waitForEvent<{ message: { text: string; isEdited: boolean } }>(
      bobSocket,
      'message:updated'
    );
    await request(baseUrl)
      .patch(`/chat/${chatId}/message/${messageId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ text: 'Real-time edited!' });
    const editedEvt = await bobEditedPromise;
    expect(editedEvt.message.text).toBe('Real-time edited!');
    expect(editedEvt.message.isEdited).toBe(true);

    const bobDeletedPromise = waitForEvent<{ message: { isDeleted: boolean } }>(
      bobSocket,
      'message:deleted'
    );
    await request(baseUrl)
      .delete(`/chat/${chatId}/message/${messageId}`)
      .set('Authorization', `Bearer ${aliceToken}`);
    const deletedEvt = await bobDeletedPromise;
    expect(deletedEvt.message.isDeleted).toBe(true);

    const bobTypingPromise = waitForEvent<{ chatId: string; userId: string }>(
      bobSocket,
      'typing:start'
    );
    aliceSocket.emit('typing:start', { chatId });
    const typingEvt = await bobTypingPromise;
    expect(typingEvt).toEqual({ chatId, userId: aliceId });

    const disconnectPromise = waitForEvent<string>(aliceSocket, 'disconnect');
    await request(baseUrl)
      .post('/auth/logout')
      .set('Authorization', `Bearer ${aliceToken}`);
    await disconnectPromise;
  });
});
