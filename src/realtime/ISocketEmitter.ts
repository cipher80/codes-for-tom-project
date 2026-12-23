export interface ISocketEmitter {
  emitToChat(chatId: string, event: string, payload: unknown): void;
  emitToUser(userId: string, event: string, payload: unknown): void;
  emitToUsers(userIds: string[], event: string, payload: unknown): void;
  joinUsersToChat(userIds: string[], chatId: string): void;
  leaveUserFromChat(userId: string, chatId: string): void;
  disconnectSession(sessionId: string): void;
}
