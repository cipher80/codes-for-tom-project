import { Router, type RequestHandler } from 'express';
import type { AuthController } from '../controllers/AuthController';
import type { AuthMiddleware } from '../middlewares/authMiddleware';
import { validateRequest } from '../middlewares/validateMiddleware';
import { loginSchema, signupSchema } from '../validators/auth.validator';

export function createAuthRouter(
  authController: AuthController,
  authMiddleware: AuthMiddleware,
  authRateLimiter?: RequestHandler
): Router {
  const router = Router();
  const limitMiddleware: RequestHandler =
    authRateLimiter ?? ((_req, _res, next) => next());

  router.post('/signup', limitMiddleware, validateRequest(signupSchema), authController.signup);
  router.post('/login', limitMiddleware, validateRequest(loginSchema), authController.login);
  router.post('/logout', authMiddleware.authenticate, authController.logout);
  router.get('/me', authMiddleware.authenticate, authController.me);

  return router;
}
