import admin from 'firebase-admin';
import type { Firestore } from 'firebase-admin/firestore';
import { env } from './env';

export class FirebaseClient {
  private readonly app: admin.app.App;
  private readonly firestore: Firestore;

  constructor() {
    if (admin.apps.length > 0) {
      this.app = admin.app();
    } else {
      this.app = admin.initializeApp({
        credential: admin.credential.cert({
          projectId: env.FIREBASE_PROJECT_ID,
          clientEmail: env.FIREBASE_CLIENT_EMAIL,
          privateKey: env.FIREBASE_PRIVATE_KEY,
        }),
      });
    }

    this.firestore = this.app.firestore();
    this.firestore.settings({ ignoreUndefinedProperties: true });
  }

  public getFirestore(): Firestore {
    return this.firestore;
  }

  public getChatsCollectionName(): string {
    return env.FIRESTORE_COLLECTION_PREFIX
      ? `${env.FIRESTORE_COLLECTION_PREFIX}_chats`
      : 'chats';
  }
}
