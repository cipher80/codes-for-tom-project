export interface SessionRecord {
  id: string;
  userId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface CreateSessionInput {
  id: string;
  userId: string;
  expiresAt: Date;
}

export interface ISessionRepository {
  create(input: CreateSessionInput, transaction?: unknown): Promise<SessionRecord>;
  findById(id: string, transaction?: unknown): Promise<SessionRecord | null>;
  revokeById(id: string, revokedAt: Date, transaction?: unknown): Promise<void>;
  deleteExpiredOrRevoked(beforeDate: Date): Promise<number>;
}
