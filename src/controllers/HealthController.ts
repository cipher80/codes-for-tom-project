import type { NextFunction, Request, Response } from 'express';

export interface HealthProbe {
  checkPostgres(): Promise<boolean>;
  checkFirestore(): Promise<boolean>;
}

export class HealthController {
  constructor(private readonly healthProbe?: HealthProbe) {}

  public check = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!this.healthProbe) {
        res.status(200).json({
          success: true,
          status: 'ok',
          checks: { postgres: 'up', firestore: 'up' },
        });
        return;
      }

      const [pgOk, firestoreOk] = await Promise.all([
        this.healthProbe.checkPostgres().catch(() => false),
        this.healthProbe.checkFirestore().catch(() => false),
      ]);

      const allHealthy = pgOk && firestoreOk;
      res.status(allHealthy ? 200 : 503).json({
        success: allHealthy,
        status: allHealthy ? 'ok' : 'degraded',
        checks: {
          postgres: pgOk ? 'up' : 'down',
          firestore: firestoreOk ? 'up' : 'down',
        },
      });
    } catch (error) {
      next(error);
    }
  };
}
