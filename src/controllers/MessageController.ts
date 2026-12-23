import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../errors/AppError';
import type { MessageService } from '../services/MessageService';

export class MessageController {
  constructor(private readonly messageService: MessageService) {}

  public sendMessage = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const { chatId } = req.params as { chatId: string };
      const { senderId, text } = req.body as { senderId: string; text: string };
      const message = await this.messageService.sendMessage({
        requesterId: req.user.id,
        chatId,
        senderId,
        text,
      });

      res.status(201).json({
        success: true,
        data: { message },
      });
    } catch (error) {
      next(error);
    }
  };

  public getMessages = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const { chatId } = req.params as { chatId: string };
      const { limit, cursor } = req.query as unknown as { limit: number; cursor?: string };

      const result = await this.messageService.getMessages({
        requesterId: req.user.id,
        chatId,
        limit: Number(limit ?? 50),
        cursor,
      });

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  public markMessageRead = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const { chatId, messageId } = req.params as { chatId: string; messageId: string };
      const { userId } = req.body as { userId: string };

      const message = await this.messageService.markMessageRead({
        requesterId: req.user.id,
        chatId,
        messageId,
        userId,
      });

      res.status(200).json({
        success: true,
        data: { message },
      });
    } catch (error) {
      next(error);
    }
  };

  public updateLastSeen = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const { chatId } = req.params as { chatId: string };
      const { userId, messageId } = req.body as { userId: string; messageId: string };

      const lastSeen = await this.messageService.updateLastSeen({
        requesterId: req.user.id,
        chatId,
        userId,
        messageId,
      });

      res.status(200).json({
        success: true,
        data: { lastSeen },
      });
    } catch (error) {
      next(error);
    }
  };

  public editMessage = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const { chatId, messageId } = req.params as { chatId: string; messageId: string };
      const { text } = req.body as { text: string };

      const message = await this.messageService.editMessage({
        requesterId: req.user.id,
        chatId,
        messageId,
        text,
      });

      res.status(200).json({
        success: true,
        data: { message },
      });
    } catch (error) {
      next(error);
    }
  };

  public deleteMessage = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const { chatId, messageId } = req.params as { chatId: string; messageId: string };
      const message = await this.messageService.deleteMessage({
        requesterId: req.user.id,
        chatId,
        messageId,
      });

      res.status(200).json({
        success: true,
        data: { message },
      });
    } catch (error) {
      next(error);
    }
  };
}
