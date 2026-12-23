import {
  FieldValue,
  Timestamp,
  type DocumentData,
  type DocumentSnapshot,
  type Firestore,
} from 'firebase-admin/firestore';
import { v4 as uuidv4 } from 'uuid';
import { AppError, InternalServerError, NotFoundError } from '../../errors/AppError';
import type {
  CreateMessageInput,
  GetMessagesInput,
  IMessageRepository,
  LastSeenRecord,
  MessageRecord,
  PaginatedMessages,
} from '../interfaces/IMessageRepository';

export class FirestoreMessageRepository implements IMessageRepository {
  constructor(
    private readonly firestore: Firestore,
    private readonly chatsCollectionName: string
  ) {}

  private chatDocRef(chatId: string) {
    return this.firestore.collection(this.chatsCollectionName).doc(chatId);
  }

  private messagesCollectionRef(chatId: string) {
    return this.chatDocRef(chatId).collection('messages');
  }

  private receiptsCollectionRef(chatId: string, messageId: string) {
    return this.messagesCollectionRef(chatId).doc(messageId).collection('receipts');
  }

  private toIsoString(value: unknown): string {
    if (value instanceof Timestamp) {
      return value.toDate().toISOString();
    }
    if (value instanceof Date) {
      return value.toISOString();
    }
    if (typeof value === 'string') {
      return value;
    }
    return new Date().toISOString();
  }

  private toMillis(value: unknown): number {
    if (value instanceof Timestamp) {
      return value.toMillis();
    }
    if (value instanceof Date) {
      return value.getTime();
    }
    if (typeof value === 'string') {
      const parsed = Date.parse(value);
      return Number.isNaN(parsed) ? 0 : parsed;
    }
    return 0;
  }

  private async loadReadReceipts(
    chatId: string,
    messageId: string
  ): Promise<Record<string, string>> {
    const receiptSnap = await this.receiptsCollectionRef(chatId, messageId).get();
    const readBy: Record<string, string> = {};
    for (const doc of receiptSnap.docs) {
      const data = doc.data();
      readBy[doc.id] = this.toIsoString(data.readAt);
    }
    return readBy;
  }

  private async mapMessageDoc(
    chatId: string,
    snap: DocumentSnapshot<DocumentData>
  ): Promise<MessageRecord> {
    const data = snap.data() ?? {};
    const readBy = await this.loadReadReceipts(chatId, snap.id);

    return {
      id: snap.id,
      chatId,
      senderId: String(data.senderId ?? ''),
      text: Boolean(data.isDeleted) ? '' : String(data.text ?? ''),
      createdAt: this.toIsoString(data.createdAt),
      updatedAt: this.toIsoString(data.updatedAt),
      isEdited: Boolean(data.isEdited),
      isDeleted: Boolean(data.isDeleted),
      readBy,
    };
  }

  public async ensureChatDocument(
    chatId: string,
    type: 'direct' | 'group',
    memberIds: string[]
  ): Promise<void> {
    try {
      const ref = this.chatDocRef(chatId);
      await this.firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
          tx.set(ref, {
            chatId,
            type,
            memberIds,
            lastSeen: {},
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else {
          tx.update(ref, {
            memberIds,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[FirestoreMessageRepository.ensureChatDocument] Error:', error);
      throw new InternalServerError('Failed to synchronize chat document in Firestore');
    }
  }

  public async deleteChatDocument(chatId: string): Promise<void> {
    try {
      await this.chatDocRef(chatId).delete();
    } catch (error) {
      console.error('[FirestoreMessageRepository.deleteChatDocument] Error:', error);
      throw new InternalServerError('Failed to delete chat document in Firestore');
    }
  }

  public async createMessage(input: CreateMessageInput): Promise<MessageRecord> {
    try {
      const chatRef = this.chatDocRef(input.chatId);
      const messageId = uuidv4();
      const msgRef = this.messagesCollectionRef(input.chatId).doc(messageId);
      const senderReceiptRef = this.receiptsCollectionRef(input.chatId, messageId).doc(
        input.senderId
      );
      const now = Timestamp.now();

      await this.firestore.runTransaction(async (tx) => {
        const chatSnap = await tx.get(chatRef);
        if (!chatSnap.exists) {
          tx.set(chatRef, {
            chatId: input.chatId,
            lastSeen: {},
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        tx.set(msgRef, {
          senderId: input.senderId,
          text: input.text,
          createdAt: now,
          updatedAt: now,
          isEdited: false,
          isDeleted: false,
        });

        tx.set(senderReceiptRef, {
          userId: input.senderId,
          readAt: now,
        });

        tx.set(
          chatRef,
          {
            lastMessage: {
              id: messageId,
              senderId: input.senderId,
              text: input.text,
              createdAt: now,
            },
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      });

      const createdSnap = await msgRef.get();
      return await this.mapMessageDoc(input.chatId, createdSnap);
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[FirestoreMessageRepository.createMessage] Error:', error);
      throw new InternalServerError('Failed to store message in Firestore');
    }
  }

  public async getMessages(input: GetMessagesInput): Promise<PaginatedMessages> {
    try {
      const collection = this.messagesCollectionRef(input.chatId);
      let query = collection.orderBy('createdAt', 'desc').limit(input.limit + 1);

      if (input.cursor) {
        const cursorSnap = await collection.doc(input.cursor).get();
        if (!cursorSnap.exists) {
          throw new NotFoundError('Pagination cursor message not found');
        }
        query = collection
          .orderBy('createdAt', 'desc')
          .startAfter(cursorSnap)
          .limit(input.limit + 1);
      }

      const snapshot = await query.get();
      const docs = snapshot.docs;
      const hasMore = docs.length > input.limit;
      const pageDocs = hasMore ? docs.slice(0, input.limit) : docs;

      const mapped = await Promise.all(
        pageDocs.map((doc) => this.mapMessageDoc(input.chatId, doc))
      );
      const messages = mapped.reverse();

      const nextCursor = hasMore && pageDocs.length > 0 ? pageDocs[pageDocs.length - 1].id : null;
      return { messages, nextCursor };
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[FirestoreMessageRepository.getMessages] Error:', error);
      throw new InternalServerError('Failed to query messages from Firestore');
    }
  }

  public async getMessageById(chatId: string, messageId: string): Promise<MessageRecord | null> {
    try {
      const snap = await this.messagesCollectionRef(chatId).doc(messageId).get();
      return snap.exists ? await this.mapMessageDoc(chatId, snap) : null;
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[FirestoreMessageRepository.getMessageById] Error:', error);
      throw new InternalServerError('Failed to fetch message from Firestore');
    }
  }

  public async markMessageRead(input: {
    chatId: string;
    messageId: string;
    userId: string;
  }): Promise<MessageRecord> {
    try {
      const msgRef = this.messagesCollectionRef(input.chatId).doc(input.messageId);
      const receiptRef = this.receiptsCollectionRef(input.chatId, input.messageId).doc(input.userId);
      const now = Timestamp.now();

      await this.firestore.runTransaction(async (tx) => {
        const [msgSnap, receiptSnap] = await Promise.all([tx.get(msgRef), tx.get(receiptRef)]);
        if (!msgSnap.exists) {
          throw new NotFoundError('Message not found in this chat');
        }
        if (!receiptSnap.exists) {
          tx.set(receiptRef, {
            userId: input.userId,
            readAt: now,
          });
        }
      });

      const updatedSnap = await msgRef.get();
      return await this.mapMessageDoc(input.chatId, updatedSnap);
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[FirestoreMessageRepository.markMessageRead] Error:', error);
      throw new InternalServerError('Failed to mark message read in Firestore');
    }
  }

  public async updateLastSeen(input: {
    chatId: string;
    userId: string;
    messageId: string;
  }): Promise<LastSeenRecord> {
    try {
      const chatRef = this.chatDocRef(input.chatId);
      const msgRef = this.messagesCollectionRef(input.chatId).doc(input.messageId);
      const now = Timestamp.now();

      return await this.firestore.runTransaction(async (tx) => {
        const [chatSnap, msgSnap] = await Promise.all([tx.get(chatRef), tx.get(msgRef)]);
        if (!msgSnap.exists) {
          throw new NotFoundError('Message not found in this chat');
        }

        const targetCreatedAt = msgSnap.data()?.createdAt;
        const targetMillis = this.toMillis(targetCreatedAt);
        const chatData = chatSnap.exists ? chatSnap.data() ?? {} : {};
        const lastSeenMap = (chatData.lastSeen ?? {}) as Record<
          string,
          { messageId?: string; seenAt?: unknown; messageCreatedAt?: unknown }
        >;
        const existing = lastSeenMap[input.userId];
        const existingMillis = existing ? this.toMillis(existing.messageCreatedAt) : 0;

        if (existing && existingMillis > targetMillis) {
          return {
            chatId: input.chatId,
            userId: input.userId,
            messageId: String(existing.messageId ?? input.messageId),
            seenAt: this.toIsoString(existing.seenAt),
          };
        }

        tx.set(
          chatRef,
          {
            lastSeen: {
              [input.userId]: {
                messageId: input.messageId,
                seenAt: now,
                messageCreatedAt: targetCreatedAt ?? now,
              },
            },
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );

        return {
          chatId: input.chatId,
          userId: input.userId,
          messageId: input.messageId,
          seenAt: now.toDate().toISOString(),
        };
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[FirestoreMessageRepository.updateLastSeen] Error:', error);
      throw new InternalServerError('Failed to update last seen in Firestore');
    }
  }

  public async editMessage(input: {
    chatId: string;
    messageId: string;
    text: string;
  }): Promise<MessageRecord> {
    try {
      const msgRef = this.messagesCollectionRef(input.chatId).doc(input.messageId);
      const chatRef = this.chatDocRef(input.chatId);
      const now = Timestamp.now();

      await this.firestore.runTransaction(async (tx) => {
        const [msgSnap, chatSnap] = await Promise.all([tx.get(msgRef), tx.get(chatRef)]);
        if (!msgSnap.exists) {
          throw new NotFoundError('Message not found in this chat');
        }

        tx.update(msgRef, {
          text: input.text,
          isEdited: true,
          updatedAt: now,
        });

        const lastMessage = chatSnap.data()?.lastMessage as { id?: string } | undefined;
        if (lastMessage?.id === input.messageId) {
          tx.set(
            chatRef,
            {
              lastMessage: { text: input.text },
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
        }
      });

      const updatedSnap = await msgRef.get();
      return await this.mapMessageDoc(input.chatId, updatedSnap);
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[FirestoreMessageRepository.editMessage] Error:', error);
      throw new InternalServerError('Failed to edit message in Firestore');
    }
  }

  public async softDeleteMessage(input: {
    chatId: string;
    messageId: string;
  }): Promise<MessageRecord> {
    try {
      const msgRef = this.messagesCollectionRef(input.chatId).doc(input.messageId);
      const chatRef = this.chatDocRef(input.chatId);
      const now = Timestamp.now();

      await this.firestore.runTransaction(async (tx) => {
        const [msgSnap, chatSnap] = await Promise.all([tx.get(msgRef), tx.get(chatRef)]);
        if (!msgSnap.exists) {
          throw new NotFoundError('Message not found in this chat');
        }

        tx.update(msgRef, {
          text: '',
          isDeleted: true,
          updatedAt: now,
        });

        const lastMessage = chatSnap.data()?.lastMessage as { id?: string } | undefined;
        if (lastMessage?.id === input.messageId) {
          tx.set(
            chatRef,
            {
              lastMessage: { text: '[deleted]' },
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true }
          );
        }
      });

      const updatedSnap = await msgRef.get();
      return await this.mapMessageDoc(input.chatId, updatedSnap);
    } catch (error) {
      if (error instanceof AppError) throw error;
      console.error('[FirestoreMessageRepository.softDeleteMessage] Error:', error);
      throw new InternalServerError('Failed to delete message in Firestore');
    }
  }
}
