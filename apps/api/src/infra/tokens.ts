/** Dependency-injection tokens for shared infrastructure. */
export const envToken = Symbol('env');
export const prismaToken = Symbol('prisma');
export const redisToken = Symbol('redis');
/** The music provider the catalog uses (budget-counted Audius). Tests replace it with a fake. */
export const musicProviderToken = Symbol('musicProvider');
/** The Redis calls the catalog makes, with a short timeout. Tests replace it with a fake. */
export const keyValueStoreToken = Symbol('keyValueStore');
