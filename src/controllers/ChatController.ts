import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../errors/AppError';
import type { ChatService } from '../services/ChatService';

export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  public createOrGetChat = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const { userAId, userBId } = req.body as { userAId: string; userBId: string };
      const { chat, created } = await this.chatService.createOrGetDirectChat({
        requesterId: req.user.id,
        userAId,
        userBId,
      });

      res.status(created ? 201 : 200).json({
        success: true,
        chatId: chat.id,
        data: { chat, created },
      });
    } catch (error) {
      next(error);
    }
  };

  public createGroupChat = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const { name, memberIds } = req.body as { name: string; memberIds: string[] };
      const chat = await this.chatService.createGroupChat({
        requesterId: req.user.id,
        name,
        memberIds,
      });

      res.status(201).json({
        success: true,
        chatId: chat.id,
        data: { chat },
      });
    } catch (error) {
      next(error);
    }
  };

  public addGroupMembers = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const { chatId } = req.params as { chatId: string };
      const { memberIds } = req.body as { memberIds: string[] };
      const chat = await this.chatService.addGroupMembers({
        requesterId: req.user.id,
        chatId,
        memberIds,
      });

      res.status(200).json({
        success: true,
        data: { chat },
      });
    } catch (error) {
      next(error);
    }
  };

  public removeGroupMember = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const { chatId, memberId } = req.params as { chatId: string; memberId: string };
      const result = await this.chatService.removeGroupMember({
        requesterId: req.user.id,
        chatId,
        targetUserId: memberId,
      });

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  public listUserChats = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const { userId } = req.params as { userId: string };
      const chats = await this.chatService.listUserChats({
        requesterId: req.user.id,
        targetUserId: userId,
      });

      res.status(200).json({
        success: true,
        data: { chats },
      });
    } catch (error) {
      next(error);
    }
  };
}
