export interface ITransactionManager {
  withTransaction<T>(work: (transaction: unknown) => Promise<T>): Promise<T>;
}
