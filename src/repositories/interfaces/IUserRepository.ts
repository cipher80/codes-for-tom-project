export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicUserRecord {
  id: string;
  name: string;
  email: string;
  createdAt: Date;
}

export interface CreateUserInput {
  name: string;
  email: string;
  passwordHash: string;
}

export interface PaginatedUsers {
  users: PublicUserRecord[];
  total: number;
  limit: number;
  offset: number;
}

export interface IUserRepository {
  findById(id: string, transaction?: unknown): Promise<UserRecord | null>;
  findByIds(ids: string[], transaction?: unknown): Promise<UserRecord[]>;
  findByEmail(email: string, transaction?: unknown): Promise<UserRecord | null>;
  create(input: CreateUserInput, transaction?: unknown): Promise<UserRecord>;
  listAll(
    excludeUserId?: string,
    pagination?: { limit: number; offset: number }
  ): Promise<PaginatedUsers>;
}
