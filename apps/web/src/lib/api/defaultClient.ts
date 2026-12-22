import { createApiClient } from './apiClient';

/**
 * The one API client the whole page shares. It must be one: session renewal is shared by every
 * request through the same client, so a second client would renew the session a second time.
 */
export const defaultApiClient = createApiClient();
