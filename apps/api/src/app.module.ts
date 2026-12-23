import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AllExceptionsFilter } from './common/common';
import { DatabaseModule } from './database/database.module';
import { AgentsModule } from './modules/agents/agents';
import { AiModule } from './modules/ai/ai';
import { AnalyticsModule } from './modules/analytics/analytics';
import { ApprovalsModule } from './modules/approvals/approvals';
import { AccountsModule } from './modules/accounts/accounts';
import { ApplyModule } from './modules/apply/apply';
import { CommunicationsModule } from './modules/communications/communications';
import { MessagesModule } from './modules/messages/messages';
import { InboxModule } from './modules/inbox/inbox';
import { TemplatesModule } from './modules/templates/templates';
import { FreelanceModule } from './modules/freelance/freelance';
import { PostsModule } from './modules/posts/posts';
import { AlertsModule } from './modules/posts/alerts';
import { CaptureModule } from './modules/posts/capture';
import { PortfolioModule } from './modules/portfolio/portfolio';
import { McpModule } from './modules/mcp/mcp';
import { ApplicationsModule } from './modules/applications/applications';
import { AuthGuard, AuthModule } from './modules/auth/auth';
import { AutomationModule } from './modules/automation/automation';
import { CompaniesModule } from './modules/companies/companies';
import { DocumentsModule } from './modules/documents/documents';
import { EmailModule } from './modules/email/email';
import { EvidenceModule } from './modules/evidence/evidence';
import { HomeModule } from './modules/home/home';
import { GithubModule } from './modules/github/github';
import { InterviewsModule } from './modules/interviews/interviews';
import { JobSourcesModule } from './modules/job-sources/job-sources';
import { JobsModule } from './modules/jobs/jobs';
import { KnowledgeModule } from './modules/knowledge/knowledge';
import { MatchingModule } from './modules/matching/matching';
import { NotificationsModule } from './modules/notifications/notifications';
import { ProfileModule } from './modules/profile/profile';
import { RecruitersModule } from './modules/recruiters/recruiters';
import { ResearchModule } from './modules/research/research';
import { ResumeModule } from './modules/resume/resume.module';
import { SkillIntelligenceModule } from './modules/skills/skills';
import { GrowthModule } from './modules/growth/growth';
import { JournalModule } from './modules/journal/journal';
import { SystemModule } from './modules/system/system';

/** Domain modules shared by the API process and the worker process. */
export const DOMAIN_MODULES = [
  DatabaseModule,
  AuthModule,
  AiModule,
  ProfileModule,
  EvidenceModule,
  SkillIntelligenceModule,
  GrowthModule,
  JournalModule,
  ResumeModule,
  GithubModule,
  KnowledgeModule,
  NotificationsModule,
  JobsModule,
  JobSourcesModule,
  ResearchModule,
  MatchingModule,
  DocumentsModule,
  ApplicationsModule,
  RecruitersModule,
  PostsModule,
  AlertsModule,
  CaptureModule,
  CompaniesModule,
  EmailModule,
  InterviewsModule,
  AnalyticsModule,
  AgentsModule,
  AutomationModule,
  HomeModule,
  ApprovalsModule,
  AccountsModule,
  ApplyModule,
  MessagesModule,
  InboxModule,
  TemplatesModule,
  CommunicationsModule,
  FreelanceModule,
  PortfolioModule,
  McpModule,
  SystemModule,
];

@Module({
  imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 300 }]), ...DOMAIN_MODULES],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useExisting: AuthGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
