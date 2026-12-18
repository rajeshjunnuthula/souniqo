import { z } from 'zod';

/** `GET /health/live`: the process is running. */
export const healthLiveSchema = z.object({
  status: z.literal('ok'),
});
export type HealthLive = z.infer<typeof healthLiveSchema>;

export const dependencyStatusSchema = z.enum(['up', 'down']);
export type DependencyStatus = z.infer<typeof dependencyStatusSchema>;

/** `GET /health/ready`: the dependencies needed to serve traffic are reachable. */
export const healthReadySchema = z.object({
  status: z.enum(['ok', 'unavailable']),
  checks: z.object({
    postgres: dependencyStatusSchema,
    redis: dependencyStatusSchema,
  }),
});
export type HealthReady = z.infer<typeof healthReadySchema>;
