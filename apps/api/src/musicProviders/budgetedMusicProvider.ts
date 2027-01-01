import type { LogSink } from '../common/logSink.js';
import type { MusicProvider as ProviderId } from '@souniqo/database';
import type {
  MoodRequest,
  MusicProvider,
  PageRequest,
  ProviderTrack,
  ProviderTrackPage,
  StreamResolution,
  TrendingRequest,
} from './musicProvider.js';
import { ProviderUnavailableError } from './musicProviderErrors.js';
import type { MonthlyRequestBudget } from './monthlyRequestBudget.js';

export interface ProviderBudgetSettings {
  /** Calls the provider's plan allows in a month. */
  monthlyLimit: number;
  /** Log a warning when this share of the month's calls is used. */
  warnFraction: number;
  /** From this share on, only the calls the app cannot do without are made. */
  optionalStopFraction: number;
}

type Operation = 'search' | 'trending' | 'mood' | 'track' | 'stream';
type Priority = 'essential' | 'core' | 'optional';

/**
 * Essential: never refused (a play link). Core: refused only when the whole month is used up.
 * Optional: refused once the month is nearly used up, so the rest is kept for search and playing.
 */
const priorityOf: Record<Operation, Priority> = {
  stream: 'essential',
  search: 'core',
  trending: 'optional',
  mood: 'optional',
  track: 'optional',
};

/** Wraps a provider and counts every call against the month's allowance. */
export class BudgetedMusicProvider implements MusicProvider {
  private readonly warnAt: number;
  private readonly optionalStopAt: number;

  constructor(
    private readonly inner: MusicProvider,
    private readonly budget: MonthlyRequestBudget,
    private readonly settings: ProviderBudgetSettings,
    private readonly log: LogSink,
  ) {
    this.warnAt = Math.ceil(settings.monthlyLimit * settings.warnFraction);
    this.optionalStopAt = Math.ceil(
      settings.monthlyLimit * settings.optionalStopFraction,
    );
  }

  get id(): ProviderId {
    return this.inner.id;
  }

  async searchTracks(
    query: string,
    page: PageRequest,
  ): Promise<ProviderTrackPage> {
    await this.admit('search');
    return this.inner.searchTracks(query, page);
  }

  async getTrending(request: TrendingRequest): Promise<ProviderTrackPage> {
    await this.admit('trending');
    return this.inner.getTrending(request);
  }

  async getByMood(request: MoodRequest): Promise<ProviderTrackPage> {
    await this.admit('mood');
    return this.inner.getByMood(request);
  }

  async getTrack(providerTrackId: string): Promise<ProviderTrack | undefined> {
    await this.admit('track');
    return this.inner.getTrack(providerTrackId);
  }

  async resolveStream(providerTrackId: string): Promise<StreamResolution> {
    await this.admit('stream');
    return this.inner.resolveStream(providerTrackId);
  }

  private async admit(operation: Operation): Promise<void> {
    const used = await this.budget.record();
    if (used === undefined) {
      return;
    }
    this.logMilestones(used);

    const priority = priorityOf[operation];
    const refused =
      (priority === 'optional' && used >= this.optionalStopAt) ||
      (priority === 'core' && used > this.settings.monthlyLimit);
    if (refused) {
      throw new ProviderUnavailableError(
        'The music service allowance for this month is used up.',
      );
    }
  }

  /** Each milestone is logged once, by the call that crosses it. */
  private logMilestones(used: number): void {
    if (used === this.warnAt) {
      this.log.warn(
        `Music service: ${used} of ${this.settings.monthlyLimit} monthly calls used.`,
      );
    } else if (used === this.optionalStopAt) {
      this.log.warn(
        'Music service: optional calls are now refused for the rest of the month.',
      );
    } else if (used === this.settings.monthlyLimit) {
      this.log.error('Music service: the monthly allowance is used up.');
    }
  }
}
