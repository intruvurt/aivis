import type { Request, Response, NextFunction } from 'express';

export function authOptional(req: Request, res: Response, next: NextFunction): void {
    next();
}
