import { BadRequestException, PipeTransform } from '@nestjs/common';
import type { z, ZodSchema, ZodTypeAny } from 'zod';

/**
 * Parse a request body (or param) with a zod schema.
 *
 * This is the only validation layer in the API — there are no class-validator
 * DTOs. The recorder posts JSON from a browser on someone else's website, so
 * every ingest payload is untrusted input that has to be bounded and typed
 * before it reaches SQL, and the same schemas already define the wire format
 * for the runner and the dashboard.
 *
 * Usage: `@Body(new ZodPipe(StartSessionRequest)) body: StartSessionRequest`
 */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodSchema<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;

    // Flatten to `path: message` lines. Zod's raw issue list is accurate but
    // unreadable in a terminal, and this is what a CI log will show.
    const details = result.error.issues.map((issue) => {
      const path = issue.path.join('.');
      return path ? `${path}: ${issue.message}` : issue.message;
    });

    throw new BadRequestException({
      message: 'Request validation failed',
      errors: details,
    });
  }
}

/**
 * Parse a value that came out of a jsonb column.
 *
 * TypeSQL types jsonb as `any` — it has no way to know what is inside — so
 * this is where such a value becomes a real type again. Generic over the
 * schema rather than its output type so that `.default()`s resolve to the
 * parsed (required) shape rather than the input (optional) one.
 */
export function parseJsonb<S extends ZodTypeAny>(
  schema: S,
  value: unknown,
  context: string,
): z.infer<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data as z.infer<S>;
  throw new Error(
    `Stored ${context} does not match its schema: ${result.error.issues
      .map((issue) => `${issue.path.join('.')} ${issue.message}`)
      .join('; ')}`,
  );
}
