import type { NextFunction, Request, Response } from 'express';
import { z, ZodError } from 'zod';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Item') => new HttpError(404, `${what} not found.`);
export const forbidden = (msg = 'You do not have permission to do this.') => new HttpError(403, msg);

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  return schema.parse(data);
}

/**
 * Validate a PATCH body. Zod 4 applies `.default()` even inside `.partial()`,
 * so keep only the keys the client actually sent.
 */
export function parsePatch<T extends z.ZodObject<any>>(schema: T, data: unknown): Partial<z.infer<T>> {
  const input = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const parsed = schema.partial().parse(input) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(parsed).filter(([k]) => k in input)) as Partial<z.infer<T>>;
}

export function intParam(v: unknown): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Invalid id.');
  return n;
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    const first = err.issues[0];
    const field = first?.path.join('.');
    return res.status(400).json({ error: field ? `${field}: ${first.message}` : first?.message ?? 'Invalid input.' });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  const e = err as { type?: string; status?: number; message?: string };
  if (e?.type === 'entity.too.large') return res.status(413).json({ error: 'File is too large.' });
  if (e?.message?.includes('UNIQUE constraint failed')) return res.status(409).json({ error: 'This already exists.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
}

// Reusable field schemas
export const zDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .nullable();
export const zDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Use YYYY-MM-DDTHH:mm')
  .nullable();
export const zTime = z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:mm');
export const zUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((s) => s === '' || /^(https?:\/\/|\/uploads\/)/i.test(s), 'Must start with https://');
export const zId = z.number().int().positive();
