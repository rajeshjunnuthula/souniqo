import { type ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerLimitDetail } from '@nestjs/throttler';
import { ApiException } from '../common/apiException.js';

/** "45 seconds", "5 minutes": a wait a person can act on. */
export function describeWait(seconds: number): string {
  if (seconds < 90) {
    return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  }
  return `${Math.ceil(seconds / 60)} minutes`;
}

/**
 * The stock guard names its header after the limiter ("Retry-After-loginPerEmail"), which
 * no client looks for, and throws its own error shape. This answers in our standard
 * format with a standard Retry-After header whichever limit was hit.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected override async throwThrottlingException(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    const seconds = Math.max(1, Math.ceil(detail.timeToBlockExpire));
    const { res } = this.getRequestResponse(context);
    this.setResponseHeader(res, 'Retry-After', seconds);
    throw new ApiException(
      429,
      'RATE_LIMITED',
      `Too many attempts. Try again in ${describeWait(seconds)}.`,
    );
  }
}
