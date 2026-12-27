import { z } from 'zod';

const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ });
const redisUrl = z.url({ protocol: /^rediss?$/ });

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    API_HOST: z.string().min(1).default('127.0.0.1'),
    API_PORT: z.coerce.number().int().min(0).max(65535).default(4000),
    /** Reverse proxies in front of the API. Client addresses are wrong unless this is exact. */
    TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(5).optional(),
    /** Comma-separated. Compared exactly with the Origin header. */
    ALLOWED_ORIGINS: z
      .string()
      .transform((value) => value.split(',').map((origin) => origin.trim()))
      .pipe(z.array(z.string().regex(/^[a-z][a-z0-9+.-]*:\/\/[^/*\s]+$/i, 'not an origin')).min(1)),
    DATABASE_URL: postgresUrl,
    /** Of each instance. All together have to stay below `max_connections` of PostgreSQL. */
    DATABASE_CONNECTIONS: z.coerce.number().int().min(2).max(200).default(20),
    REDIS_URL: redisUrl,
    /** Root of the keys that sign access tokens and protect emailed codes. */
    AUTH_SECRET: z.string().min(43, 'needs at least 43 characters of random data'),
    SMTP_URL: z.url({ protocol: /^smtps?$/ }),
    MAIL_FROM: z.string().min(3),
    /** Clients upload and download here themselves, so it has to be reachable for them. */
    S3_ENDPOINT: z.url({ protocol: /^https?$/ }),
    S3_REGION: z.string().min(1),
    S3_BUCKET: z.string().min(3),
    S3_ACCESS_KEY_ID: z.string().min(1),
    S3_SECRET_ACCESS_KEY: z.string().min(1),
    /** Clients connect here themselves. */
    LIVEKIT_URL: z.url({ protocol: /^wss?$/ }),
    /** Where the API reaches LiveKit, if that is not the same. */
    LIVEKIT_API_URL: z.url({ protocol: /^https?$/ }).optional(),
    LIVEKIT_API_KEY: z.string().min(1),
    LIVEKIT_API_SECRET: z.string().min(32, 'needs at least 32 characters'),
    MAX_FILE_MB: z.coerce.number().int().min(1).max(2000).default(25),
    /** For all files of one person together. */
    STORAGE_QUOTA_MB: z.coerce.number().int().min(1).default(1024),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    if (env.TRUSTED_PROXY_HOPS === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['TRUSTED_PROXY_HOPS'],
        message: 'must be set in production, or rate limits count every client as one',
      });
    }
    for (const key of ['DATABASE_URL', 'REDIS_URL'] as const) {
      if (decodeURIComponent(new URL(env[key]).password).length < 24) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'needs a password of at least 24 characters in production',
        });
      }
    }
    if (!URL.parse(env.SMTP_URL)?.password) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_URL'],
        message: 'needs a user name and password in production',
      });
    }
    if (!env.S3_ENDPOINT.startsWith('https://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['S3_ENDPOINT'],
        message: 'must use https:// in production',
      });
    }
    if (!env.LIVEKIT_URL.startsWith('wss://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['LIVEKIT_URL'],
        message: 'must use wss:// in production',
      });
    }
    if (env.S3_SECRET_ACCESS_KEY.length < 24) {
      ctx.addIssue({
        code: 'custom',
        path: ['S3_SECRET_ACCESS_KEY'],
        message: 'needs at least 24 characters in production',
      });
    }
    if (env.ALLOWED_ORIGINS.some((origin) => origin.startsWith('http://'))) {
      ctx.addIssue({
        code: 'custom',
        path: ['ALLOWED_ORIGINS'],
        message: 'must not contain http:// origins in production',
      });
    }
  })
  .transform((env) => ({
    ...env,
    TRUSTED_PROXY_HOPS: env.TRUSTED_PROXY_HOPS ?? 0,
    LIVEKIT_API_URL: env.LIVEKIT_API_URL ?? env.LIVEKIT_URL.replace(/^ws/, 'http'),
  }));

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
