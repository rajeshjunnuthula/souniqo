import type { AuthContext } from '../auth/authTypes.js';

// Extends Express's global Request so handlers can read what our middleware and guards set.
declare global {
  namespace Express {
    interface Request {
      requestId: string;
      auth?: AuthContext;
    }
  }
}
