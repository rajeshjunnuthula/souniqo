/** Dependency-injection tokens for shared infrastructure. */
export const envToken = Symbol('env');
export const prismaToken = Symbol('prisma');
export const redisToken = Symbol('redis');
/** Counts every rate limit, shared through Redis where a limit asks for it. */
export const rateLimitStorageToken = Symbol('rateLimitStorage');
/** The music provider the catalog uses (budget-counted Audius). Tests replace it with a fake. */
export const musicProviderToken = Symbol('musicProvider');
/** The Redis calls the catalog makes, with a short timeout. Tests replace it with a fake. */
export const keyValueStoreToken = Symbol('keyValueStore');
/** What turns a sentence into searches (Gemini, or undefined without a key). Tests replace it. */
export const searchInterpreterToken = Symbol('searchInterpreter');
