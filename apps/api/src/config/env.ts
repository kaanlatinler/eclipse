import { z } from 'zod';

const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ });
const redisUrl = z.url({ protocol: /^rediss?$/ });

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    API_HOST: z.string().min(1).default('127.0.0.1'),
    API_PORT: z.coerce.number().int().min(0).max(65535).default(4000),
    /** Reverse proxies in front of the API. Client addresses are wrong unless this is exact. */
    TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    /** Comma-separated. Compared exactly with the Origin header. */
    ALLOWED_ORIGINS: z
      .string()
      .transform((value) => value.split(',').map((origin) => origin.trim()))
      .pipe(z.array(z.string().regex(/^[a-z][a-z0-9+.-]*:\/\/[^/*\s]+$/i, 'not an origin')).min(1)),
    DATABASE_URL: postgresUrl,
    REDIS_URL: redisUrl,
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    for (const key of ['DATABASE_URL', 'REDIS_URL'] as const) {
      if (decodeURIComponent(new URL(env[key]).password).length < 24) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'needs a password of at least 24 characters in production',
        });
      }
    }
    if (env.ALLOWED_ORIGINS.some((origin) => origin.startsWith('http://'))) {
      ctx.addIssue({
        code: 'custom',
        path: ['ALLOWED_ORIGINS'],
        message: 'must not contain http:// origins in production',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Throws with the names of the bad variables, never their values. */
export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;
  const problems = result.error.issues.map(
    (issue) => `  ${issue.path.join('.')}: ${issue.message}`,
  );
  throw new Error(`Invalid environment:\n${problems.join('\n')}`);
}
