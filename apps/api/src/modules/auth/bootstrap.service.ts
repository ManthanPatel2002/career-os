import { Injectable } from '@nestjs/common';
import { DEFAULT_JOB_TITLES, DEFAULT_LOCATION_TIERS, DEFAULT_MATCH_WEIGHTS, LOCATION_MODEL_VERSION, isTimeZone, zoneName } from '@careeros/shared';
import { config } from '../../config';
import { DbService } from '../../database/database.module';

/** v2 daily schedule (the person's own time zone): full scan 08:00, incremental hourly 09:00-20:00, report 21:00. */
export const V2_SCHEDULE_RULES = [
  { name: 'Full scan (08:00)', cron: '0 8 * * *', task: 'full_scan', params: { includeFreelance: true, minMatchScore: 60 } },
  { name: 'Incremental scans (hourly until 21:00)', cron: '0 9-20 * * *', task: 'incremental_scan', params: { includeFreelance: true } },
  { name: 'Daily report (21:00)', cron: '0 21 * * *', task: 'daily_report', params: {} },
];

/** v3 M6: goals to review, tasks and revisions due, certificates that run out. */
export const GROWTH_RULE = { name: 'Goals, learning and certificates', cron: '15 9 * * *', task: 'growth_reminders', params: {} };

/** v3 M7: Friday afternoon, a look at what the work journal holds for the week. Silent for people who do not keep one. */
export const JOURNAL_RULE = { name: 'Work week summary', cron: '5 17 * * 5', task: 'journal_weekly', params: {} };

/** v3 M9: the last complete month, and a look at the resume and the portfolio. */
export const MONTHLY_RULES = [
  { name: 'Monthly career report', cron: '25 8 1 * *', task: 'monthly_report', params: {} },
  { name: 'Resume and portfolio check', cron: '35 9 5 * *', task: 'portfolio_review', params: {} },
];

/** Creates the per-user defaults: empty profile, settings, automation rules. No fake data. */
@Injectable()
export class BootstrapService {
  constructor(private readonly db: DbService) {}

  async initUser(userId: string, name: string, email: string, zone?: string) {
    const timeZone = isTimeZone(zone) ? zoneName(zone) : config().TZ_DEFAULT;
    await this.db.profiles.updateOne(
      { userId },
      { $setOnInsert: { userId, fullName: name, email, preferences: { locationTiers: [...DEFAULT_LOCATION_TIERS], locationModelVersion: LOCATION_MODEL_VERSION, includeInternationalOnsite: false, jobTitles: DEFAULT_JOB_TITLES, employmentTypes: ['full_time', 'contract', 'freelance'], workModes: ['onsite', 'hybrid', 'remote'], salaryCurrency: 'INR', openToRelocation: false, minMatchScore: 60 } } },
      { upsert: true },
    );
    await this.db.settings.updateOne(
      { userId },
      {
        $setOnInsert: {
          userId,
          timeZone,
          scheduleVersion: 5, // new users get the current rules directly
          ai: {
            providers: [
              {
                id: 'ollama-local',
                kind: 'ollama',
                label: 'Ollama (local)',
                baseUrl: config().OLLAMA_URL,
                model: 'qwen2.5:3b',
                embeddingModel: 'nomic-embed-text',
                enabled: false,
                allowPersonalData: true,
                temperature: 0.3,
                maxTokens: 1500,
                timeoutMs: 120000,
                inputCostPerMTok: 0,
                outputCostPerMTok: 0,
              },
            ],
            defaultProviderId: 'ollama-local',
            fallbackProviderIds: [],
            taskRouting: {},
          },
          matchWeights: { ...DEFAULT_MATCH_WEIGHTS },
          notifications: { inApp: true, browser: false, highMatchThreshold: 75, types: {} },
          onboarding: { step: 1, startedAt: new Date() },
        },
      },
      { upsert: true },
    );
    const rules = [
      ...V2_SCHEDULE_RULES,
      { name: 'Follow-up reminders', cron: '45 9 * * *', task: 'follow_up_reminders', params: {} },
      { name: 'Job expiry check', cron: '30 13 * * *', task: 'expiry_check', params: {} },
      GROWTH_RULE,
      JOURNAL_RULE,
      { name: 'Weekly career report', cron: '20 18 * * 0', task: 'weekly_report', params: {} },
      ...MONTHLY_RULES,
    ];
    for (const r of rules) {
      await this.db.rules.updateOne({ userId, task: r.task }, { $setOnInsert: { userId, enabled: true, timezone: timeZone, ...r } }, { upsert: true });
    }
  }
}
