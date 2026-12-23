import { describe, expect, it, vi } from 'vitest';
import { SequelizeTransactionManager } from '../src/repositories/postgres/SequelizeTransactionManager';
import { FirestoreMessageRepository } from '../src/repositories/firestore/FirestoreMessageRepository';

describe('Infrastructure Adapters (SequelizeTransactionManager & FirestoreMessageRepository)', () => {
  it('SequelizeTransactionManager commits on success and rolls back on failure', async () => {
    const commit = vi.fn().mockResolvedValue(undefined);
    const rollback = vi.fn().mockResolvedValue(undefined);
    const fakeSequelize = {
      transaction: vi.fn().mockResolvedValue({ commit, rollback }),
    } as unknown as import('sequelize').Sequelize;

    const txManager = new SequelizeTransactionManager(fakeSequelize);

    const okResult = await txManager.withTransaction(async () => 'committed');
    expect(okResult).toBe('committed');
    expect(commit).toHaveBeenCalledTimes(1);
    expect(rollback).not.toHaveBeenCalled();

    await expect(
      txManager.withTransaction(async () => {
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
    expect(rollback).toHaveBeenCalledTimes(1);
  });

  it('FirestoreMessageRepository stores read receipts in the receipts subcollection', async () => {
    const receipts = new Map<string, { userId: string; readAt: Date }>();
    const messageData = {
      senderId: 'user-1',
      text: 'Hello subcollection',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      isEdited: false,
      isDeleted: false,
    };

    const makeReceiptDocRef = (uid: string) => ({
      id: uid,
      async get() {
        const val = receipts.get(uid);
        return { exists: Boolean(val), id: uid, data: () => val };
      },
      async set(data: { userId: string; readAt: { toDate?: () => Date } }) {
        receipts.set(uid, {
          userId: data.userId,
          readAt: data.readAt.toDate ? data.readAt.toDate() : new Date(),
        });
      },
    });

    const fakeReceiptsCollection = {
      doc: (uid: string) => makeReceiptDocRef(uid),
      async get() {
        return {
          docs: Array.from(receipts.entries()).map(([id, data]) => ({
            id,
            data: () => data,
          })),
        };
      },
    };

    const fakeMessageDoc = {
      id: 'msg-1',
      exists: true,
      data: () => messageData,
      get: async () => ({ id: 'msg-1', exists: true, data: () => messageData }),
      collection: (name: string) => {
        if (name === 'receipts') return fakeReceiptsCollection;
        throw new Error(`Unexpected subcollection ${name}`);
      },
    };

    const fakeChatDoc = {
      collection: (name: string) => {
        if (name === 'messages') {
          return {
            doc: () => fakeMessageDoc,
          };
        }
        throw new Error(`Unexpected collection ${name}`);
      },
    };

    const fakeFirestore = {
      collection: () => ({
        doc: () => fakeChatDoc,
      }),
      runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          get: async (ref: { get: () => Promise<unknown> }) => ref.get(),
          set: async (ref: { set?: (d: unknown) => Promise<void> }, data: unknown) => {
            if (ref.set) await ref.set(data);
          },
        };
        return fn(tx);
      },
    } as unknown as import('firebase-admin/firestore').Firestore;

    const repo = new FirestoreMessageRepository(fakeFirestore, 'chat_backend_chats');
    const updated = await repo.markMessageRead({
      chatId: 'chat-1',
      messageId: 'msg-1',
      userId: 'user-2',
    });

    expect(receipts.has('user-2')).toBe(true);
    expect(updated.readBy['user-2']).toBeTypeOf('string');
  });
});
