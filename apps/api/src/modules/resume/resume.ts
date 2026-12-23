import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import {
  extractText,
  formatRange,
  parseResumeText,
  renderResumeDocx,
  fromJsonResume,
  renderResumePdf,
  renderResumeText,
  sniffDocument,
  type ParsedResume,
  type ResumeDocument,
} from '@careeros/document-engine';
import { resumeExtractionPrompt, resumeExtractionSchema } from '@careeros/ai';
import { PRESENCE_TYPES, keywordDemand, keywordMatch, normalizeSkill, openClaims, resumeVersionSchema, skillCategory, skillKey, type OpenClaim, type PresenceType, type ResumeVersionInput } from '@careeros/shared';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, TokenScope, oid } from '../../common/common';
import { config } from '../../config';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { AiModule, AiService } from '../ai/ai';
import { EvidenceModule, EvidenceService } from '../evidence/evidence';
import { ProfileModule, ProfileService, TRUSTED } from '../profile/profile';
import { StorageService } from '../storage/storage.service';

const importSchema = z.object({
  parsed: z.any().optional(),
  profileFields: z.array(z.enum(['fullName', 'headline', 'summary', 'email', 'phone', 'location'])).default([]),
  experiences: z.array(z.number().int().min(0)).default([]),
  projects: z.array(z.number().int().min(0)).default([]),
  education: z.array(z.number().int().min(0)).default([]),
  certifications: z.array(z.number().int().min(0)).default([]),
  skills: z.array(z.string().max(80)).default([]),
  /** The user reviewed the data on the confirmation screen and marks it verified. */
  markVerified: z.boolean().default(false),
});

@Injectable()
export class ResumeService {
  constructor(
    private readonly db: DbService,
    private readonly storage: StorageService,
    private readonly profile: ProfileService,
    private readonly ai: AiService,
    private readonly audit: AuditService,
    private readonly evidence: EvidenceService,
  ) {}

  async upload(userId: string, file: Express.Multer.File | undefined, useAi: boolean) {
    if (!file) throw new BadRequestException('No file uploaded (field "file")');
    if (file.size > config().MAX_UPLOAD_MB * 1024 * 1024) throw new BadRequestException(`File exceeds ${config().MAX_UPLOAD_MB} MB`);
    const kind = sniffDocument(file.buffer);
    // A career profile exported from here, or a file from another tool that writes the open JSON Resume format.
    const json = kind ? null : fromJsonResume(file.buffer.toString('utf8'));
    if (json) return this.uploadJson(userId, file, json);
    if (!kind) throw new BadRequestException('Only PDF, DOCX and JSON Resume files are accepted');
    const { path, sha256 } = await this.storage.save('resumes', userId, file.buffer, kind);
    const dup = await this.db.resumes.findOne({ userId, sha256, kind: 'upload', deletedAt: null }).lean();
    const name = file.originalname.replace(/[^\w.\- ()]/g, '_').slice(0, 120);
    const doc = await this.db.resumes.create({ userId, kind: 'upload', name, fileName: name, mime: kind === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: file.size, storagePath: path, sha256, status: 'uploaded' });
    await this.audit.log({ userId, action: 'resume.upload', entity: 'resume', entityId: String(doc._id), meta: { size: file.size, kind, duplicateOf: dup ? String((dup as any)._id) : null } });
    try {
      const { text, pages } = await extractText(file.buffer, kind);
      if (text.replace(/\s/g, '').length < 50) throw new Error('No selectable text found (scanned PDF?). OCR is not supported; upload a text PDF or DOCX.');
      let parsed: ParsedResume = parseResumeText(text);
      let method: 'heuristic' | 'llm+heuristic' = 'heuristic';
      if (useAi && (await this.ai.canRun(userId, true))) {
        try {
          const { data } = await this.ai.structured(userId, { task: 'resume_extraction', messages: resumeExtractionPrompt(text), containsPersonalData: true, temperature: 0 }, resumeExtractionSchema);
          parsed = mergeParsed(parsed, data as any);
          method = 'llm+heuristic';
        } catch (e) {
          parsed.warnings.push(`AI extraction failed, heuristic result shown: ${(e as Error).message.slice(0, 160)}`);
        }
      } else if (useAi) {
        parsed.warnings.push('AI extraction skipped: no local model or consented provider is configured.');
      }
      await this.db.resumes.updateOne({ _id: doc._id }, { extractedText: text, parsed: { ...parsed, pages }, parseMethod: method, status: 'parsed' });
      return { id: String(doc._id), status: 'parsed', parseMethod: method, parsed, duplicateOf: dup ? String((dup as any)._id) : null };
    } catch (e) {
      await this.db.resumes.updateOne({ _id: doc._id }, { status: 'failed', parsed: { warnings: [(e as Error).message] } });
      throw new BadRequestException(`Could not read the document: ${(e as Error).message}`);
    }
  }

  private async uploadJson(userId: string, file: Express.Multer.File, parsed: ParsedResume) {
    const { path, sha256 } = await this.storage.save('resumes', userId, file.buffer, 'json');
    const dup: any = await this.db.resumes.findOne({ userId, sha256, kind: 'upload', deletedAt: null }).lean();
    const name = file.originalname.replace(/[^\w.\- ()]/g, '_').slice(0, 120);
    const text = [parsed.headline, parsed.summary, ...parsed.experiences.flatMap((e) => [[e.title, e.organization].filter(Boolean).join(', '), ...e.bullets]), ...parsed.projects.flatMap((p) => [p.title, ...p.bullets, p.skills.join(', ')]), parsed.skills.map((s) => s.name).join(', ')].filter(Boolean).join('\n');
    const doc = await this.db.resumes.create({ userId, kind: 'upload', name, fileName: name, mime: 'application/json', size: file.size, storagePath: path, sha256, status: 'parsed', extractedText: text, parsed, parseMethod: 'json_resume' });
    await this.audit.log({ userId, action: 'resume.upload', entity: 'resume', entityId: String(doc._id), meta: { size: file.size, kind: 'json', duplicateOf: dup ? String(dup._id) : null } });
    return { id: String(doc._id), status: 'parsed', parseMethod: 'json_resume', parsed, duplicateOf: dup ? String(dup._id) : null };
  }

  /**
   * Lines in the documents people see that claim something no proof backs: the default resume, cover letters of open
   * applications and texts about the person. A figure counts as backed when an achievement proves it or says how it is known,
   * or when its role or project has a document attached.
   */
  async claims(userId: string) {
    const [versions, letters, texts, achievements, items, skills]: [any[], any[], any[], any[], any[], Awaited<ReturnType<EvidenceService['skills']>>] = await Promise.all([
      this.db.resumes.find({ userId, kind: 'version', deletedAt: null }).select('name content isDefault').sort({ isDefault: -1, updatedAt: -1 }).limit(1).lean(),
      this.db.appDocs.find({ userId, type: 'cover_letter', deletedAt: null }).select('title content jobId updatedAt').sort({ updatedAt: -1 }).limit(20).lean(),
      this.db.presence.find({ userId }).select('type text').sort({ updatedAt: -1 }).limit(12).lean(),
      this.evidence.list(userId),
      this.profile.listItems(userId).then((xs: any[]) => xs.filter((i) => TRUSTED.includes(i.verification))),
      this.evidence.skills(userId),
    ]);
    const jobs: any[] = await this.db.jobs.find({ userId, _id: { $in: letters.map((l) => l.jobId).filter(Boolean) } }).select('title company').lean();
    const shown = new Set(skills.skills.filter((s) => s.strength === 'demonstrated').map((s) => skillKey(s.name)));
    const withProof = await Promise.all(items.map(async (i) => ((await this.profile.resolveRefs(userId, i.evidenceRefs ?? [])).some((r) => r.found) ? [i.title, i.description, ...(i.bullets ?? [])].filter(Boolean).join('\n') : '')));
    // Only what an achievement can prove: its open figures are taken out of the text that backs others.
    const proven = achievements.map((a) => { const text = [a.title, a.situation, a.task, a.action, a.result].filter(Boolean).join('\n'); return a.openFigures.reduce((s: string, c: string) => s.split(c).join(' '), text); });
    const backed = [...proven, ...withProof].join('\n');
    const owner = (line: string) => {
      const i = items.find((x) => ['experience', 'project'].includes(x.type) && (x.bullets ?? []).some((b: string) => b.trim() === line.trim()));
      return i ? { id: String(i._id), type: i.type as string, title: i.title as string } : null;
    };
    const out: Array<OpenClaim & { document: { kind: 'resume' | 'cover_letter' | 'text'; id: string; name: string; href: string }; entry: { id: string; type: string; title: string } | null }> = [];
    const scan = (text: string, document: (typeof out)[number]['document']) => { for (const c of openClaims(text, backed, shown)) out.push({ ...c, document, entry: owner(c.line) }); };
    for (const v of versions) {
      const d = await this.buildDocument(userId, v.content ?? {});
      scan([d.summary, ...d.experience.flatMap((e) => e.bullets), ...d.projects.flatMap((p) => p.bullets)].filter(Boolean).join('\n'), { kind: 'resume', id: String(v._id), name: v.name, href: `/resume-studio?version=${v._id}` });
    }
    for (const l of letters) {
      const j = jobs.find((x) => String(x._id) === String(l.jobId));
      const text = typeof l.content === 'string' ? l.content : (l.content?.text ?? '');
      if (text) scan(text, { kind: 'cover_letter', id: String(l._id), name: `Cover letter${j ? `: ${[j.title, j.company].filter(Boolean).join(', ')}` : ''}`, href: l.jobId ? `/job/${l.jobId}` : '/applications' });
    }
    for (const t of texts) scan(t.text ?? '', { kind: 'text', id: String(t._id), name: PRESENCE_TYPES[t.type as PresenceType]?.label ?? 'Text about you', href: '/brand?view=texts' });
    return { documents: versions.length + letters.length + texts.length, total: out.length, claims: out.slice(0, 40) };
  }

  /** Save the user-confirmed extraction into the career profile, avoiding duplicates. */
  async importParsed(userId: string, resumeId: string, input: z.infer<typeof importSchema>) {
    const r: any = await this.db.resumes.findOne({ _id: resumeId, userId, deletedAt: null }).lean();
    if (!r) throw new NotFoundException('Resume not found');
    const parsed: ParsedResume = input.parsed ?? r.parsed;
    const verification = input.markVerified ? 'verified' : 'extracted';
    const evidence = `resume:${r.name}`;
    const counts = { profileFields: 0, experiences: 0, projects: 0, education: 0, certifications: 0, skills: 0, skippedDuplicates: 0 };

    if (input.profileFields.length) {
      const set: Record<string, unknown> = {};
      for (const f of input.profileFields) {
        const v = (parsed as any)[f];
        if (v) {
          set[f] = v;
          set[`fieldVerification.${f}`] = verification;
          counts.profileFields++;
        }
      }
      if (Object.keys(set).length) await this.db.profiles.updateOne({ userId }, { $set: set, $inc: { profileVersion: 1 } }, { upsert: true });
    }
    const existing: any[] = await this.db.items.find({ userId, deletedAt: null }).lean();
    const has = (type: string, title: string, org?: string | null) =>
      existing.some((e) => e.type === type && e.title.trim().toLowerCase() === title.trim().toLowerCase() && (!org || !e.organization || e.organization.toLowerCase() === org.toLowerCase()));
    const create = async (type: string, data: Record<string, unknown>, key: 'experiences' | 'projects' | 'education' | 'certifications') => {
      if (!String(data.title ?? '').trim()) return;
      if (has(type, data.title as string, data.organization as string)) {
        counts.skippedDuplicates++;
        return;
      }
      await this.db.items.create({ userId, type, source: 'resume', sourceRef: String(r._id), verification, evidence: [evidence], ...data });
      counts[key]++;
    };
    for (const i of input.experiences) {
      const e = parsed.experiences[i];
      if (e) await create('experience', { title: e.title, organization: e.organization, location: e.location, startDate: e.startDate, endDate: e.endDate, current: e.current, bullets: e.bullets }, 'experiences');
    }
    for (const i of input.projects) {
      const p = parsed.projects[i];
      if (p) await create('project', { title: p.title, startDate: p.startDate, endDate: p.endDate, current: !p.endDate, bullets: p.bullets, skills: p.skills }, 'projects');
    }
    for (const i of input.education) {
      const e = parsed.education[i];
      if (e) await create('education', { title: e.title, organization: e.organization, startDate: e.startDate, endDate: e.endDate, level: e.grade }, 'education');
    }
    for (const i of input.certifications) {
      const c = parsed.certifications[i];
      if (c) await create('certification', { title: c.title, organization: c.organization }, 'certifications');
    }
    const skillNames = input.skills.length ? input.skills : [];
    counts.skills = await this.profile.upsertSkills(
      userId,
      skillNames.map((n) => ({ name: n, category: parsed.skills.find((s) => s.name === n)?.category ?? skillCategory(n) })),
      'resume',
      verification,
      evidence,
    );
    await this.db.resumes.updateOne({ _id: r._id }, { status: 'reviewed' });
    await this.profile.bumpVersion(userId);
    await this.audit.log({ userId, action: 'resume.import', entity: 'resume', entityId: resumeId, meta: counts });
    return counts;
  }

  list(userId: string, kind?: string) {
    return this.db.resumes
      .find({ userId, deletedAt: null, ...(kind ? { kind } : {}) })
      .select('-history')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
  }

  async get(userId: string, id: string) {
    const r = await this.db.resumes.findOne({ _id: id, userId, deletedAt: null }).lean();
    if (!r) throw new NotFoundException('Resume not found');
    return r;
  }

  async remove(userId: string, id: string) {
    const r: any = await this.db.resumes.findOne({ _id: id, userId, deletedAt: null }).select('+storagePath');
    if (!r) throw new NotFoundException('Resume not found');
    await this.db.resumes.updateOne({ _id: id }, { deletedAt: new Date() });
    await this.storage.remove(r.storagePath);
    await this.audit.log({ userId, action: 'resume.delete', entity: 'resume', entityId: id });
    return { ok: true };
  }

  async original(userId: string, id: string) {
    const r: any = await this.db.resumes.findOne({ _id: id, userId, kind: 'upload', deletedAt: null }).select('+storagePath');
    if (!r?.storagePath) throw new NotFoundException('File not found');
    return { buf: await this.storage.read(r.storagePath), name: r.fileName, mime: r.mime };
  }

  // ---------------- versions ----------------
  async createVersion(userId: string, input: ResumeVersionInput, extra: Record<string, unknown> = {}) {
    await this.assertOwnedItems(userId, input);
    const count = await this.db.resumes.countDocuments({ userId, kind: 'version' });
    const doc = await this.db.resumes.create({ userId, kind: 'version', name: input.name, content: input, jobId: input.jobId ?? null, status: 'draft', version: 1, history: [{ at: new Date(), note: 'created', content: input }], isDefault: count === 0, ...extra });
    return doc.toObject();
  }

  async updateVersion(userId: string, id: string, input: ResumeVersionInput) {
    await this.assertOwnedItems(userId, input);
    const r = await this.db.resumes.findOneAndUpdate(
      { _id: id, userId, kind: 'version', deletedAt: null },
      { $set: { content: input, name: input.name, status: 'draft' }, $inc: { version: 1 }, $push: { history: { $each: [{ at: new Date(), note: 'edited', content: input }], $slice: -30 } } },
      { new: true },
    ).lean();
    if (!r) throw new NotFoundException('Resume version not found');
    return r;
  }

  async approve(userId: string, id: string) {
    const r = await this.db.resumes.findOneAndUpdate({ _id: id, userId, kind: 'version' }, { $set: { status: 'approved' } }, { new: true }).lean();
    if (!r) throw new NotFoundException('Resume version not found');
    await this.audit.log({ userId, action: 'resume.approve', entity: 'resume', entityId: id });
    return r;
  }

  async setDefault(userId: string, id: string) {
    await this.db.resumes.updateMany({ userId, kind: 'version' }, { $set: { isDefault: false } });
    await this.db.resumes.updateOne({ _id: id, userId }, { $set: { isDefault: true } });
    return { ok: true };
  }

  private async assertOwnedItems(userId: string, input: ResumeVersionInput) {
    const ids = [...input.experienceIds, ...input.projectIds, ...input.educationIds, ...(input.certificationIds ?? [])];
    if (!ids.length) return;
    const n = await this.db.items.countDocuments({ _id: { $in: ids }, userId, deletedAt: null });
    if (n !== new Set(ids).size) throw new BadRequestException('Resume references items that are not in your profile');
  }

  /** Base version from every trusted profile item. */
  async versionFromProfile(userId: string, name = 'Master resume') {
    const items: any[] = await this.db.items.find({ userId, deletedAt: null, inApplications: { $ne: false }, verification: { $in: ['verified', 'user'] } }).sort({ order: 1, startDate: -1 }).lean();
    const p: any = await this.profile.get(userId);
    const ids = (t: string) => items.filter((i) => i.type === t).map((i) => String(i._id));
    if (!items.length) throw new BadRequestException('No verified profile items yet. Verify your profile first.');
    return this.createVersion(userId, {
      name,
      headline: p.headline ?? null,
      summary: p.summary ?? null,
      skills: items.filter((i) => i.type === 'skill').map((s) => s.title),
      experienceIds: ids('experience'),
      projectIds: ids('project'),
      educationIds: ids('education'),
      certificationIds: ids('certification'),
      bulletOverrides: {},
      jobId: null,
      notes: null,
    });
  }

  /** Assemble a renderable document. Items come from the DB, so content is always grounded. */
  async buildDocument(userId: string, content: ResumeVersionInput): Promise<ResumeDocument> {
    const p: any = await this.profile.get(userId);
    const ids = [...content.experienceIds, ...content.projectIds, ...content.educationIds, ...(content.certificationIds ?? [])];
    const items: any[] = await this.db.items.find({ _id: { $in: ids }, userId, deletedAt: null }).lean();
    const byId = new Map(items.map((i) => [String(i._id), i]));
    const pick = (list: string[]) => list.map((id) => byId.get(id)).filter(Boolean);
    const bullets = (i: any) => content.bulletOverrides?.[String(i._id)] ?? i.bullets ?? [];
    const groups = new Map<string, string[]>();
    const allSkills: any[] = await this.db.items.find({ userId, type: 'skill', deletedAt: null }).lean();
    for (const s of content.skills) {
      const cat = allSkills.find((x) => x.title.toLowerCase() === s.toLowerCase())?.category ?? skillCategory(s);
      groups.set(cat, [...(groups.get(cat) ?? []), normalizeSkill(s)]);
    }
    return {
      name: p.fullName ?? 'Your Name',
      headline: content.headline ?? p.headline,
      contact: [p.email, p.phone, p.location, p.links?.linkedin, p.links?.github, p.links?.portfolio].filter(Boolean),
      summary: content.summary ?? p.summary,
      skills: [...groups.entries()].map(([category, items]) => ({ category, items })),
      experience: pick(content.experienceIds).map((e: any) => ({ title: e.title, organization: e.organization, location: e.location, dates: formatRange(e.startDate, e.endDate, e.current), bullets: bullets(e) })),
      projects: pick(content.projectIds).map((pr: any) => ({ title: pr.title, subtitle: pr.organization ?? (pr.skills?.length ? pr.skills.slice(0, 6).join(', ') : null), dates: formatRange(pr.startDate, pr.endDate, pr.current ?? (!pr.endDate && !!pr.startDate)), bullets: bullets(pr) })),
      education: pick(content.educationIds).map((e: any) => ({ title: e.title, organization: e.organization, dates: formatRange(e.startDate, e.endDate), detail: e.level ?? e.description })),
      certifications: pick(content.certificationIds ?? []).map((c: any) => ({ title: c.title, organization: c.organization })),
    };
  }

  /** The versions with what they were built for, how well they name what posts ask for, and where they were used. */
  async studio(userId: string) {
    const versions: any[] = await this.db.resumes.find({ userId, kind: 'version', deletedAt: null }).select('name status isDefault jobId version content updatedAt createdAt').sort({ isDefault: -1, updatedAt: -1 }).limit(50).lean();
    const [built, used, open]: any[][] = await Promise.all([
      this.db.jobs.find({ userId, _id: { $in: versions.map((v) => v.jobId).filter(Boolean) } }).select('title company requirements.requiredSkills requirements.preferredSkills').lean(),
      this.db.applications.find({ userId, deletedAt: null, resumeVersionId: { $in: versions.map((v) => v._id) }, appliedAt: { $ne: null } }).select('resumeVersionId').lean(),
      // What your best open jobs ask for, best match first.
      this.db.matches.aggregate([
        { $match: { userId: oid(userId) } },
        { $sort: { score: -1, _id: -1 } },
        { $limit: 200 },
        { $lookup: { from: 'jobs', localField: 'jobId', foreignField: '_id', as: 'job', pipeline: [{ $match: { hidden: { $ne: true }, status: { $nin: ['expired', 'closed'] } } }, { $project: { 'requirements.requiredSkills': 1, 'requirements.preferredSkills': 1 } }] } },
        { $unwind: '$job' },
        { $limit: 30 },
      ]),
    ]);
    const asked = (j: any): string[] => [...(j?.requirements?.requiredSkills ?? []), ...(j?.requirements?.preferredSkills ?? [])];
    const posts = open.map((m) => asked(m.job)).filter((x) => x.length);
    const top = keywordDemand('', posts, 12).map((d) => d.skill);
    const out: Array<{ id: string; name: string; status: string; isDefault: boolean; updatedAt: Date; builtFor: { id: string; title: string; company: string | null } | null; keywords: { found: number; total: number; pct: number | null; missing: string[]; basis: 'job' | 'matches' } | null; usedIn: number }> = [];
    const texts = new Map<string, unknown>();
    for (const v of versions) {
      const page = v.content ? await this.buildDocument(userId, v.content) : null;
      const doc = page && { ...page, name: '', contact: [] };
      texts.set(String(v._id), doc);
      const job = v.jobId ? built.find((j) => String(j._id) === String(v.jobId)) : null;
      const m = doc ? keywordMatch(doc, job ? asked(job) : top) : null;
      out.push({
        id: String(v._id), name: v.name, status: v.status, isDefault: !!v.isDefault, updatedAt: v.updatedAt,
        builtFor: job ? { id: String(job._id), title: job.title, company: job.company ?? null } : null,
        keywords: m && m.total ? { found: m.found.length, total: m.total, pct: m.pct, missing: m.missing, basis: job ? 'job' : 'matches' } : null,
        usedIn: used.filter((a) => String(a.resumeVersionId) === String(v._id)).length,
      });
    }
    const demand = keywordDemand('', posts, 10).map((d) => ({ skill: d.skill, posts: d.posts, in: out.filter((v) => keywordMatch(texts.get(v.id), [d.skill]).found.length).map((v) => v.id) }));
    return { versions: out, demand: { jobs: posts.length, skills: demand } };
  }

  async export(userId: string, id: string, format: 'pdf' | 'docx' | 'txt') {
    const r: any = await this.get(userId, id);
    if (r.kind !== 'version') throw new BadRequestException('Only resume versions can be exported');
    const doc = await this.buildDocument(userId, r.content);
    const buf = format === 'pdf' ? await renderResumePdf(doc) : format === 'docx' ? await renderResumeDocx(doc) : Buffer.from(renderResumeText(doc), 'utf8');
    await this.audit.log({ userId, action: 'resume.export', entity: 'resume', entityId: id, meta: { format } });
    const base = `${doc.name.replace(/\s+/g, '_')}_${r.name.replace(/[^\w]+/g, '_')}`.slice(0, 80);
    return { buf, name: `${base}.${format}`, mime: format === 'pdf' ? 'application/pdf' : format === 'txt' ? 'text/plain; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  }

  /** Side-by-side diff data between two versions. */
  async compare(userId: string, a: string, b: string) {
    const [ra, rb]: any[] = await Promise.all([this.get(userId, a), this.get(userId, b)]);
    const [da, dbb] = await Promise.all([this.buildDocument(userId, ra.content), this.buildDocument(userId, rb.content)]);
    const flatSkills = (d: ResumeDocument) => d.skills.flatMap((s) => s.items);
    const sa = new Set(flatSkills(da));
    const sb = new Set(flatSkills(dbb));
    return {
      a: { id: a, name: ra.name, doc: da },
      b: { id: b, name: rb.name, doc: dbb },
      skillsAdded: [...sb].filter((s) => !sa.has(s)),
      skillsRemoved: [...sa].filter((s) => !sb.has(s)),
      summaryChanged: da.summary !== dbb.summary,
      headlineChanged: da.headline !== dbb.headline,
    };
  }
}

/** Prefer AI values for fields the heuristic missed; keep heuristic lists when AI returns nothing. */
function mergeParsed(h: ParsedResume, a: any): ParsedResume {
  const pick = <T>(x: T | null | undefined, y: T | null | undefined) => (x ?? y ?? null) as T | null;
  return {
    fullName: pick(h.fullName, a.fullName),
    headline: pick(h.headline, a.headline),
    summary: pick(h.summary, a.summary),
    email: pick(h.email, a.email),
    phone: pick(h.phone, a.phone),
    location: pick(h.location, a.location),
    experiences: a.experiences?.length > h.experiences.length ? a.experiences.map((e: any) => ({ ...e, current: !!e.current || !e.endDate })) : h.experiences,
    projects: a.projects?.length > h.projects.length ? a.projects : h.projects,
    education: a.education?.length > h.education.length ? a.education : h.education,
    skills: [...new Map([...h.skills, ...(a.skills ?? [])].map((s: any) => [normalizeSkill(s.name).toLowerCase(), { name: normalizeSkill(s.name), category: s.category ?? skillCategory(s.name) }])).values()],
    certifications: a.certifications?.length > h.certifications.length ? a.certifications : h.certifications,
    warnings: h.warnings,
  };
}

const exportQuery = z.object({ format: z.enum(['pdf', 'docx', 'txt']).default('pdf') });
const uploadQuery = z.object({ useAi: z.enum(['true', 'false']).optional() });

@ApiTags('resumes')
@Controller('resumes')
export class ResumeController {
  constructor(private readonly svc: ResumeService) {}

  @AgentTask('resume', 'Read an uploaded resume')
  @Post('upload')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  upload(@CurrentUser() u: AuthUser, @UploadedFile() file: Express.Multer.File, @Query(new ZodPipe(uploadQuery)) q: { useAi?: string }) {
    return this.svc.upload(u.id, file, q.useAi !== 'false');
  }
  @TokenScope('read')
  @Get()
  list(@CurrentUser() u: AuthUser, @Query('kind') kind?: string) {
    return this.svc.list(u.id, kind === 'upload' || kind === 'version' ? kind : undefined);
  }
  @Get('claims')
  claims(@CurrentUser() u: AuthUser) {
    return this.svc.claims(u.id);
  }
  @Get('studio')
  studio(@CurrentUser() u: AuthUser) {
    return this.svc.studio(u.id);
  }
  @Post('versions')
  createVersion(@CurrentUser() u: AuthUser, @Body(new ZodPipe(resumeVersionSchema)) body: ResumeVersionInput) {
    return this.svc.createVersion(u.id, body);
  }
  @Post('versions/from-profile')
  fromProfile(@CurrentUser() u: AuthUser) {
    return this.svc.versionFromProfile(u.id);
  }
  @Get('versions/:a/compare/:b')
  compare(@CurrentUser() u: AuthUser, @Param('a', ObjectIdPipe) a: string, @Param('b', ObjectIdPipe) b: string) {
    return this.svc.compare(u.id, a, b);
  }
  @Put('versions/:id')
  updateVersion(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(resumeVersionSchema)) body: ResumeVersionInput) {
    return this.svc.updateVersion(u.id, id, body);
  }
  @Post('versions/:id/approve')
  approve(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.approve(u.id, id);
  }
  @Post('versions/:id/default')
  setDefault(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.setDefault(u.id, id);
  }
  @Get('versions/:id/preview')
  async preview(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    const r: any = await this.svc.get(u.id, id);
    return { version: r, document: await this.svc.buildDocument(u.id, r.content) };
  }
  @Get('versions/:id/export')
  async export(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query(new ZodPipe(exportQuery)) q: { format: 'pdf' | 'docx' | 'txt' }, @Res({ passthrough: true }) res: Response) {
    const f = await this.svc.export(u.id, id, q.format);
    res.set({ 'Content-Type': f.mime, 'Content-Disposition': `attachment; filename="${f.name}"` });
    return new StreamableFile(f.buf);
  }
  @TokenScope('read')
  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  @Get(':id/file')
  async file(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Res({ passthrough: true }) res: Response) {
    const f = await this.svc.original(u.id, id);
    res.set({ 'Content-Type': f.mime, 'Content-Disposition': `attachment; filename="${f.name}"` });
    return new StreamableFile(f.buf);
  }
  @Post(':id/import')
  import(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(importSchema)) body: z.infer<typeof importSchema>) {
    return this.svc.importParsed(u.id, id, body);
  }
  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.remove(u.id, id);
  }
}

@Module({ imports: [ProfileModule, AiModule, EvidenceModule], providers: [ResumeService, StorageService], controllers: [ResumeController], exports: [ResumeService, StorageService] })
export class ResumeModule {}
