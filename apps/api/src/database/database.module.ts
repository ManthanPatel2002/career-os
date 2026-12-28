import { Global, Injectable, Logger, Module, type OnModuleInit } from '@nestjs/common';
import { InjectConnection, MongooseModule } from '@nestjs/mongoose';
import type { Connection, Model } from 'mongoose';
import { isTimeZone } from '@careeros/shared';
import { config } from '../config';
import { CryptoService } from '../common/crypto.service';
import { MODELS, type ModelName } from './schemas';
import { AuditService } from './audit.service';

/** Typed access to all collections. Every query in services must filter by userId. */
@Injectable()
export class DbService implements OnModuleInit {
  constructor(@InjectConnection() readonly connection: Connection) {}

  /**
   * Unique indexes are what keeps a notification, a reminder or a draft from being stored twice, so work starts only once they
   * exist. On a new database that takes a moment; later starts find them in place. A build that fails or takes long does not
   * keep the app from starting.
   */
  async onModuleInit() {
    const log = new Logger('Database');
    const built = Promise.allSettled(MODELS.map(async (m) => this.connection.model(m.name).init().catch((e: Error) => { log.warn(`Index of ${m.name}: ${e.message}`); })));
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([built, new Promise((r) => { timer = setTimeout(r, 60_000); })]);
    clearTimeout(timer);
  }

  private m(name: ModelName): Model<any> {
    return this.connection.model(name);
  }
  get users() { return this.m('User'); }
  get sessions() { return this.m('Session'); }
  get profiles() { return this.m('CareerProfile'); }
  get items() { return this.m('ProfileItem'); }
  get companies() { return this.m('Company'); }
  get achievements() { return this.m('Achievement'); }
  get resumes() { return this.m('Resume'); }
  get resumeVersions() { return this.m('ResumeVersion'); }
  get resumeExports() { return this.m('ResumeExport'); }
  get resumeSuggestions() { return this.m('ResumeSuggestion'); }
  get resumeChecks() { return this.m('ResumeCheck'); }
  get documents() { return this.m('CareerDocument'); }
  get repos() { return this.m('GithubRepo'); }
  get sources() { return this.m('JobSource'); }
  get searches() { return this.m('JobSearch'); }
  get jobs() { return this.m('Job'); }
  get records() { return this.m('SourceRecord'); }
  get jobMerges() { return this.m('OpportunityMerge'); }
  get matches() { return this.m('JobMatch'); }
  get applications() { return this.m('Application'); }
  get appVersions() { return this.m('ApplicationVersion'); }
  get appDocs() { return this.m('ApplicationDocument'); }
  /** All professional contacts; the name is kept from when they were only recruiters. */
  get recruiters() { return this.m('Recruiter'); }
  get contactMerges() { return this.m('ContactMerge'); }
  get outreach() { return this.m('Outreach'); }
  get templates() { return this.m('MessageTemplate'); }
  get scheduled() { return this.m('ScheduledMessage'); }
  get inboxMarks() { return this.m('InboxMark'); }
  get emailAccounts() { return this.m('EmailAccount'); }
  get emails() { return this.m('EmailMessage'); }
  get interviews() { return this.m('Interview'); }
  get preps() { return this.m('InterviewPrep'); }
  get conversations() { return this.m('Conversation'); }
  get aiUsage() { return this.m('AiUsage'); }
  get agentRuns() { return this.m('AgentRun'); }
  get chunks() { return this.m('KnowledgeChunk'); }
  get rules() { return this.m('AutomationRule'); }
  get runs() { return this.m('AutomationRun'); }
  get notifications() { return this.m('Notification'); }
  get cursors() { return this.m('SourceCursor'); }
  get mcpServers() { return this.m('McpServer'); }
  get mcpTools() { return this.m('McpTool'); }
  get mcpLogs() { return this.m('McpExecutionLog'); }
  get accounts() { return this.m('ConnectedAccount'); }
  get applySessions() { return this.m('ApplySession'); }
  get apiTokens() { return this.m('ApiToken'); }
  get approvals() { return this.m('IntegrationPermission'); }
  get portfolio() { return this.m('PortfolioItem'); }
  get freelance() { return this.m('FreelanceProposal'); }
  get savedSearches() { return this.m('SavedSearch'); }
  get goals() { return this.m('Goal'); }
  get learning() { return this.m('LearningItem'); }
  get journal() { return this.m('JournalEntry'); }
  get journalDrafts() { return this.m('JournalDraft'); }
  get meetings() { return this.m('Meeting'); }
  get reviews() { return this.m('ReviewDraft'); }
  get promotions() { return this.m('PromotionCase'); }
  get presence() { return this.m('PresenceText'); }
  get clientProjects() { return this.m('ClientProject'); }
  get invoices() { return this.m('Invoice'); }
  get researchRuns() { return this.m('ResearchRun'); }
  get researchEvents() { return this.m('ResearchEvent'); }
  get researchSync() { return this.m('ResearchSync'); }
  get rawItems() { return this.m('RawItem'); }
  /** Shared by all users: the public model list. */
  get llmModels() { return this.m('LlmModel'); }
  get llmCache() { return this.m('LlmCache'); }
  get reports() { return this.m('Report'); }
  get audit() { return this.m('AuditLog'); }
  get settings() { return this.m('Settings'); }

  /** The score from which a listing counts as a match worth telling the person about: their own alert threshold. */
  async matchThreshold(userId: string): Promise<number> {
    const s: any = await this.settings.findOne({ userId }).select('notifications').lean();
    return s?.notifications?.highMatchThreshold ?? 75;
  }

  /** The person's time zone: their setting, or the server's default. */
  async timeZone(userId: string): Promise<string> {
    const s: any = await this.settings.findOne({ userId }).select('timeZone').lean();
    return isTimeZone(s?.timeZone) ? s.timeZone : config().TZ_DEFAULT;
  }
}

@Global()
@Module({
  imports: [
    MongooseModule.forRootAsync({
      useFactory: () => ({ uri: config().MONGODB_URI, autoIndex: true, serverSelectionTimeoutMS: 8000, connectTimeoutMS: 10_000 }),
    }),
    MongooseModule.forFeature(MODELS.map((m) => ({ name: m.name, schema: m.schema }))),
  ],
  providers: [DbService, CryptoService, AuditService],
  exports: [DbService, CryptoService, AuditService, MongooseModule],
})
export class DatabaseModule {}
