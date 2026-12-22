/**
 * Company research (v3 M4): reads public pages about a target company and offers what it found, each fact with its page.
 * Nothing enters the company record until the user keeps it. A summary may only repeat notes the user kept.
 */
import { BadRequestException, Body, Controller, Injectable, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { checkBrief, companyBriefPrompt, companyBriefSchema, detectInjection, hashText } from '@careeros/ai';
import { boardOf, researchCompany, type Finding, type Get } from '@careeros/integrations';
import { companyFindingsSchema, companyIntro } from '@careeros/shared';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe } from '../../common/common';
import { publicReader } from '../../common/public-fetch';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { AiService } from '../ai/ai';

/** Figures in a finding change from week to week; turning one down should hold for the next count too. */
const dismissKey = (f: { key: string; text: string }) => hashText(`${f.key}|${f.text.replace(/\d[\d.,]*/g, '#')}`);

@Injectable()
export class CompanyResearchService {
  /** Replaced in tests: nothing there reaches the internet. */
  reader: () => Get = publicReader;
  private readonly busy = new Set<string>();

  constructor(
    private readonly db: DbService,
    private readonly ai: AiService,
    private readonly audit: AuditService,
  ) {}

  private async one(userId: string, id: string): Promise<any> {
    const c = await this.db.companies.findOne({ _id: id, userId }).select('+dismissedFindings').lean();
    if (!c) throw new NotFoundException('Company not found');
    return c;
  }

  async run(userId: string, id: string) {
    const c = await this.one(userId, id);
    if (this.busy.has(id)) throw new BadRequestException('Research for this company is already running.');
    this.busy.add(id);
    try {
      const norms = [c.companyNorm, ...(c.aliasNorms ?? [])];
      const jobs: any[] = await this.db.jobs.find({ userId, $or: [{ companyNorm: { $in: norms } }, { company: { $in: [c.name, ...(c.aliases ?? [])] } }] }).select('url description').sort({ firstSeenAt: -1 }).limit(200).lean();
      const boards = jobs.map((j) => boardOf(j.url ?? '')).filter((b): b is NonNullable<typeof b> => !!b);
      const r = await researchCompany({ name: c.name, website: c.website, boards: boards.slice(0, 1) }, this.reader());
      const found: Finding[] = [...r.findings];
      const skipped = [...r.skipped];
      const intro = companyIntro(c.name, jobs.map((j) => ({ text: j.description ?? '', url: j.url })));
      if (intro?.url) found.push({ key: 'posts.intro', source: 'job_posts', topic: 'overview', text: `In its job posts: “${intro.quote}”`, sourceUrl: intro.url });
      const kept = new Set((c.research ?? []).map((n: any) => n.text));
      const dismissed = new Set(c.dismissedFindings ?? []);
      const now = new Date();
      const findings = found
        .filter((f) => {
          if (!detectInjection(f.text).length) return true;
          skipped.push({ source: f.source, reason: 'Its text contains instructions aimed at an AI, so it was not used.' });
          return false;
        })
        .filter((f) => !kept.has(f.text) && !dismissed.has(dismissKey(f)))
        // Already in the record: nothing to decide.
        .filter((f) => !f.field || [c[f.field]].flat().join(', ') !== f.value)
        .map((f) => ({ ...f, foundAt: now }));
      const saved: any = await this.db.companies.findOneAndUpdate({ _id: id, userId }, { $set: { findings, researchRun: { at: now, skipped } } }, { new: true }).lean();
      if (!saved) throw new NotFoundException('Company not found');
      return { findings: saved.findings, skipped, alreadyKnown: found.length - findings.length };
    } finally {
      this.busy.delete(id);
    }
  }

  /** Keep findings as sourced research notes, or turn them down. */
  async decide(userId: string, id: string, input: z.infer<typeof companyFindingsSchema>) {
    const c = await this.one(userId, id);
    const chosen: any[] = (c.findings ?? []).filter((f: any) => input.ids.includes(String(f._id)));
    if (chosen.length !== new Set(input.ids).size) throw new NotFoundException('These findings changed. Reload the page.');
    const pull = { findings: { _id: { $in: chosen.map((f) => f._id) } } };
    if (input.action === 'dismiss') {
      return this.db.companies.findOneAndUpdate({ _id: id, userId }, { $pull: pull, $addToSet: { dismissedFindings: { $each: chosen.map(dismissKey) } } }, { new: true }).lean();
    }
    if ((c.research?.length ?? 0) + chosen.length > 200) throw new BadRequestException('A company can hold 200 research notes. Delete some first.');
    const set: Record<string, unknown> = { researchedAt: new Date() };
    if (input.apply) for (const f of chosen) if (f.field && f.value) set[f.field] = f.field === 'products' ? f.value.split(', ') : f.value;
    const out = await this.db.companies.findOneAndUpdate({ _id: id, userId, 'findings._id': { $all: chosen.map((f) => f._id) } }, { $set: set, $pull: pull, $push: { research: { $each: chosen.map((f) => ({ topic: f.topic, text: f.text, sourceUrl: f.sourceUrl, recordedAt: f.foundAt })) } } }, { new: true }).lean();
    if (!out) throw new NotFoundException('These findings changed. Reload the page.');
    await this.audit.log({ userId, action: 'company.research_kept', entity: 'company', entityId: id, meta: { count: chosen.length, applied: input.apply } });
    return out;
  }

  /** Summarise the sourced notes. Without an AI provider: the newest note on each topic. */
  async brief(userId: string, id: string) {
    const c = await this.one(userId, id);
    const notes: any[] = (c.research ?? []).filter((n: any) => n.sourceUrl).slice(-30);
    if (!notes.length) throw new BadRequestException('Keep at least one finding, or save a note with a source link, first.');
    const sources = notes.map((n, i) => ({ n: i + 1, topic: n.topic, text: n.text, url: n.sourceUrl }));
    let points = [...new Map(sources.map((s) => [s.topic, s])).values()].map((s) => ({ text: s.text, refs: [s.n] }));
    let providerId = 'offline';
    let dropped = 0;
    if (await this.ai.canRun(userId, false)) {
      try {
        const { data, response } = await this.ai.structured(userId, { task: 'company_brief', containsPersonalData: false, temperature: 0.2, maxTokens: 900, messages: companyBriefPrompt(c.name, sources) }, companyBriefSchema);
        const ok = checkBrief(data.points, sources);
        dropped = ok.dropped;
        if (ok.points.length) {
          points = ok.points;
          providerId = response.providerId;
        }
      } catch {
        /* the plain version stands */
      }
    }
    const used = new Set(points.flatMap((p) => p.refs));
    const brief = { at: new Date(), providerId, dropped, points, sources: sources.filter((s) => used.has(s.n)) };
    await this.db.companies.updateOne({ _id: id, userId }, { $set: { brief } });
    return brief;
  }
}

@ApiTags('companies')
@Controller('companies/:id')
export class CompanyResearchController {
  constructor(private readonly svc: CompanyResearchService) {}
  @AgentTask('company', 'Research a company')
  @Post('research/run')
  run(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.run(u.id, id);
  }
  @Post('findings')
  decide(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(companyFindingsSchema)) b: z.infer<typeof companyFindingsSchema>) {
    return this.svc.decide(u.id, id, b);
  }
  @AgentTask('company', 'Summarise research')
  @Post('brief')
  brief(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.brief(u.id, id);
  }
}
