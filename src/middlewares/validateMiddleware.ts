import type { NextFunction, Request, Response } from 'express';
import type { AnyZodObject } from 'zod';
import { ValidationError } from '../errors/AppError';

export function validateRequest(schema: AnyZodObject) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const parsed = schema.safeParse({
        body: req.body,
        params: req.params,
        query: req.query,
      });

      if (!parsed.success) {
        const issues = parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
        throw new ValidationError('Request validation failed', issues);
      }

      if (parsed.data.body !== undefined) {
        req.body = parsed.data.body;
      }
      if (parsed.data.params !== undefined) {
        req.params = parsed.data.params;
      }
      if (parsed.data.query !== undefined) {
        req.query = parsed.data.query;
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}
