/**
 * The Documents page: one list over files that already live elsewhere (saved resumes, uploaded CVs, letters, uploads, profile
 * texts, review drafts, proposals). Nothing is copied. Each kind is changed and deleted by its own routes; this only reads.
 */
import { Controller, Get, Injectable, NotFoundException, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { extractText, renderResumeText, sniffDocument } from '@careeros/document-engine';
import { LIBRARY_GROUPS, LIBRARY_GROUP_OF, LIBRARY_KINDS, PRESENCE_TYPES, REVIEW_TYPES, proposalDocument, snippet, textsOf, withoutMarks, type LibraryGroup, type LibraryKind, type LibraryRow, type PresenceType, type ReviewType } from '@careeros/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, TokenScope, ZodPipe } from '../../common/common';
import { config } from '../../config';
import { DbService } from '../../database/database.module';
import { ResumeService } from '../resume/resume';
import { StorageService } from '../storage/storage.service';

const libraryQuery = z.object({ q: z.string().trim().max(200).optional() });
const versionQuery = z.object({ version: z.coerce.number().int().min(1).max(100000).optional() });
const kindSchema = z.enum(LIBRARY_KINDS);
const PREVIEW = 20_000;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** A proposal as its file shows it. */
const proposalText = (x: { title: string; client?: string | null; text?: string | null; plan: any }) => {
  if (!x.plan?.scope) return x.text ?? '';
  const d = proposalDocument(x);
  return [d.text, ...d.sections.map((s) => [s.title, s.text, ...(s.points ?? []).map((p) => `- ${p}`)].filter(Boolean).join('\n')), d.milestones.length ? ['Milestones and payments', ...d.milestones.map((m) => `- ${[m.title, m.due, m.payment].filter(Boolean).join(' · ')}`)].join('\n') : '', d.total ? `Total: ${d.total}` : ''].filter(Boolean).join('\n\n');
};
const id = (x: any) => String(x?._id ?? x);
const has = (xs: any[]) => (row: any) => xs.includes(row.kind);

interface Use { label: string; href: string | null }
/** One earlier or current version, as the side panel lists it. */
interface Version { version: number; at: Date | null; note: string | null; current: boolean; file: string | null }

@Injectable()
export class LibraryService {
  constructor(
    private readonly db: DbService,
    private readonly resumes: ResumeService,
    private readonly storage: StorageService,
  ) {}

  /** Which records rely on which file, by `kind:id`. */
  private async uses(userId: string) {
    const [apps, sent, evidence, projects] = await Promise.all([
      this.db.applications.find({ userId, deletedAt: null, $or: [{ resumeVersionId: { $ne: null } }, { coverLetterId: { $ne: null } }] }).select('company title resumeVersionId coverLetterId').lean() as Promise<any[]>,
      this.db.appDocs.find({ userId, deletedAt: null, applicationId: { $ne: null } }).select('applicationId').lean() as Promise<any[]>,
      this.evidence(userId),
      this.db.clientProjects.find({ userId, 'contract.documentId': { $ne: null } }).select('title contract.documentId').lean() as Promise<any[]>,
    ]);
    const out = new Map<string, Use[]>();
    const add = (key: string, u: Use) => {
      const cur = out.get(key) ?? [];
      if (!cur.some((x) => x.href === u.href && x.label === u.label)) out.set(key, [...cur, u]);
    };
    const app = (a: any): Use => ({ label: `Application: ${a.company}`, href: `/applications/${a._id}` });
    for (const a of apps) {
      if (a.resumeVersionId) add(`resume:${a.resumeVersionId}`, app(a));
      if (a.coverLetterId) add(`letter:${a.coverLetterId}`, app(a));
    }
    const linked: any[] = await this.db.applications.find({ userId, deletedAt: null, _id: { $in: sent.map((d) => d.applicationId) } }).select('company').lean();
    for (const d of sent) {
      const a = linked.find((x) => id(x) === String(d.applicationId));
      if (a) add(`letter:${d._id}`, app(a));
    }
    for (const e of evidence) add(`upload:${e.document}`, e.use);
    for (const p of projects) add(`upload:${p.contract.documentId}`, { label: `Contract: ${p.title}`, href: `/freelance?project=${p._id}` });
    return out;
  }

  /** Uploads used as proof. */
  private async evidence(userId: string): Promise<Array<{ document: string; use: Use }>> {
    const f = { userId, deletedAt: null, 'evidenceRefs.kind': 'document' };
    const [achievements, items, learning, journal]: any[][] = await Promise.all([
      this.db.achievements.find(f).select('title evidenceRefs').lean(),
      this.db.items.find(f).select('title type evidenceRefs').lean(),
      this.db.learning.find(f).select('title evidenceRefs').lean(),
      this.db.journal.find({ userId, 'evidenceRefs.kind': 'document' }).select('title evidenceRefs').lean(),
    ]);
    const of = (xs: any[], use: (x: any) => Use) => xs.flatMap((x) => x.evidenceRefs.filter((r: any) => r.kind === 'document').map((r: any) => ({ document: String(r.id), use: use(x) })));
    return [
      ...of(achievements, (x) => ({ label: `Proof of: ${x.title}`, href: `/evidence/${x._id}` })),
      ...of(items, (x) => ({ label: `Proof of: ${x.title}`, href: x.type === 'skill' ? '/skills' : x.type === 'certification' ? '/learning?tab=certificates' : '/profile' })),
      ...of(learning, (x) => ({ label: `Learning: ${x.title}`, href: `/learning?open=${x._id}` })),
      ...of(journal, (x) => ({ label: `Journal: ${x.title ?? 'entry'}`, href: `/journal?open=${x._id}` })),
    ];
  }

  /** What the assistant can really find now, by `kind:id`. */
  private async indexed(userId: string): Promise<Set<string>> {
    const [docs, letters] = await Promise.all((['document', 'application_document'] as const).map((sourceType) => this.db.chunks.distinct('sourceId', { userId, sourceType })));
    return new Set([...docs.map((x: string) => `upload:${x}`), ...letters.map((x: string) => `letter:${x}`)]);
  }

  /** Text of one record, for search and preview. */
  private async textOf(userId: string, kind: LibraryKind, d: any): Promise<string> {
    if (kind === 'resume') return d.content ? renderResumeText(await this.resumes.buildDocument(userId, d)) : '';
    if (kind === 'cv') return d.extractedText ?? textsOf(d.parsed);
    if (kind === 'letter') return typeof d.content === 'string' ? d.content : textsOf(d.content);
    if (kind === 'upload') return d.text ?? '';
    if (kind === 'review') return withoutMarks(d.text ?? '');
    if (kind === 'proposal') return proposalText({ title: d.title, client: d.client, text: d.proposal, plan: d.plan });
    return d.text ?? '';
  }

  async list(userId: string, q?: string) {
    const search = q?.toLowerCase();
    const [resumes, letters, uploads, texts, reviews, proposals]: any[][] = await Promise.all([
      this.db.resumes.find({ userId, deletedAt: null }).select(`${search ? '+extractedText ' : ''}-history.content -history.facts -groundingIssues${search ? '' : ' -parsed'}`).sort({ updatedAt: -1 }).lean(),
      this.db.appDocs.find({ userId, deletedAt: null }).select('-previousVersions.content -groundingIssues').sort({ updatedAt: -1 }).limit(500).lean(),
      this.db.documents.find({ userId, deletedAt: null }).select(search ? '+text' : '').sort({ updatedAt: -1 }).lean(),
      this.db.presence.find({ userId, text: { $ne: '' } }).select('-versions.text -sources -original').sort({ updatedAt: -1 }).lean(),
      this.db.reviews.find({ userId }).select('-versions.text -sources').sort({ updatedAt: -1 }).lean(),
      this.db.freelance.find({ userId, version: { $gt: 0 } }).select('title client proposal plan version versions.v sentVersion status updatedAt createdAt').sort({ updatedAt: -1 }).lean(),
    ]);
    const [uses, indexed] = await Promise.all([this.uses(userId), this.indexed(userId)]);
    const all: Array<{ row: LibraryRow; doc: any }> = [
      ...resumes.map((d) => ({ doc: d, row: this.row(d.kind === 'version' ? 'resume' : 'cv', d, uses, indexed) })),
      ...letters.map((d) => ({ doc: d, row: this.row('letter', d, uses, indexed) })),
      ...uploads.map((d) => ({ doc: d, row: this.row('upload', d, uses, indexed) })),
      ...texts.map((d) => ({ doc: d, row: this.row('text', d, uses, indexed) })),
      ...reviews.map((d) => ({ doc: d, row: this.row('review', d, uses, indexed) })),
      ...proposals.map((d) => ({ doc: d, row: this.row('proposal', d, uses, indexed) })),
    ];
    const groups = Object.fromEntries((Object.keys(LIBRARY_GROUPS) as LibraryGroup[]).map((g) => [g, all.filter((x) => x.row.group === g).length]));
    let rows = all.map((x) => x.row);
    if (search) {
      const hits = await Promise.all(
        all.map(async ({ row, doc }) => {
          const named = [row.name, LIBRARY_GROUPS[row.group], ...row.tags].some((t) => t.toLowerCase().includes(search));
          const found = snippet(await this.textOf(userId, row.kind, doc).catch(() => ''), search);
          return named || found ? { ...row, found } : null;
        }),
      );
      rows = hits.filter((x): x is LibraryRow & { found: string | null } => !!x);
    }
    return { rows: rows.sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt)), groups, total: all.length };
  }

  private row(kind: LibraryKind, d: any, uses: Map<string, Use[]>, indexed: Set<string>): LibraryRow {
    const usedIn = uses.get(`${kind}:${d._id}`) ?? [];
    const older = { resume: Math.max(0, (d.history?.length ?? 1) - 1), cv: 0, letter: d.previousVersions?.length ?? 0, upload: d.previousVersions?.length ?? 0, text: d.versions?.length ?? 0, review: d.versions?.length ?? 0, proposal: Math.max(0, (d.versions?.length ?? 1) - 1) }[kind];
    const generated = !!d.generatedBy;
    const base = { kind, id: id(d), usedIn, versions: older + 1, tags: (d.tags ?? []) as string[], size: null as number | null, updatedAt: d.updatedAt, version: (d.version ?? 1) as number, status: null as string | null, access: (indexed.has(`${kind}:${d._id}`) ? { key: 'assistant', label: 'Assistant can read it' } : { key: 'private', label: 'Private' }) as LibraryRow['access'] };
    const draft = (s?: string) => (s === 'approved' ? 'Approved' : 'Draft');
    switch (kind) {
      case 'resume':
        return { ...base, name: d.name, group: 'resume', origin: generated ? 'generated' : 'written', status: draft(d.status), tags: d.isDefault ? ['Default'] : [] };
      case 'cv':
        return { ...base, version: 1, name: d.fileName ?? d.name, group: 'resume', origin: 'uploaded', size: d.size ?? null, status: d.status === 'reviewed' ? 'Imported' : d.status === 'failed' ? 'Could not be read' : 'Not imported yet' };
      case 'letter':
        return { ...base, name: d.title || 'Letter', group: d.type === 'cover_letter' ? 'letter' : 'other', origin: generated ? 'generated' : 'written', status: draft(d.status) };
      case 'upload':
        return { ...base, name: d.title, group: LIBRARY_GROUP_OF[d.category as keyof typeof LIBRARY_GROUP_OF] ?? 'other', origin: 'uploaded', size: d.size ?? null };
      case 'text':
        return { ...base, name: [PRESENCE_TYPES[d.type as PresenceType]?.label, d.subject?.title].filter(Boolean).join(': '), group: d.type === 'case_study' ? 'sample' : 'other', tags: [d.type === 'case_study' ? 'Case study' : d.type === 'readme' ? 'README' : 'Profile text'], origin: 'generated', status: draft(d.status), access: d.liveVersion ? { key: 'public', label: d.liveVersion === d.version ? 'Published by you' : `You published v${d.liveVersion}` } : base.access };
      case 'review':
        return { ...base, version: older + 1, name: d.title, group: 'review', origin: 'generated', tags: [REVIEW_TYPES[d.type as ReviewType]?.label].filter(Boolean) };
      case 'proposal':
        return { ...base, name: `Proposal: ${d.title}`, group: 'proposal', origin: 'written', status: d.sentVersion ? `v${d.sentVersion} sent` : 'Draft', usedIn: [{ label: `Lead: ${d.client || d.title}`, href: `/freelance?lead=${d._id}` }] };
    }
  }

  private async find(userId: string, kind: LibraryKind, docId: string): Promise<any> {
    const f = { _id: docId, userId };
    const doc: any = await {
      resume: () => this.db.resumes.findOne({ ...f, kind: 'version', deletedAt: null }).lean(),
      cv: () => this.db.resumes.findOne({ ...f, kind: 'upload', deletedAt: null }).select('+extractedText').lean(),
      letter: () => this.db.appDocs.findOne({ ...f, deletedAt: null }).lean(),
      upload: () => this.db.documents.findOne({ ...f, deletedAt: null }).select('+text').lean(),
      text: () => this.db.presence.findOne({ ...f, text: { $ne: '' } }).lean(),
      review: () => this.db.reviews.findOne(f).lean(),
      proposal: () => this.db.freelance.findOne({ ...f, version: { $gt: 0 } }).lean(),
    }[kind]();
    if (!doc) throw new NotFoundException('This file is no longer there.');
    return doc;
  }

  /** One file with its text, where it came from, its versions and what can be done with it. */
  async detail(userId: string, kind: LibraryKind, docId: string, version?: number) {
    const d = await this.find(userId, kind, docId);
    const [uses, indexed] = await Promise.all([this.uses(userId), this.indexed(userId)]);
    const row = this.row(kind, d, uses, indexed);
    const versions = this.versions(kind, d, row);
    const shown = version && version !== row.version ? versions.find((v) => v.version === version) : null;
    if (version && version !== row.version && !shown) throw new NotFoundException('That version is no longer kept.');
    const text = shown ? await this.oldText(userId, kind, d, shown.version) : await this.textOf(userId, kind, d);
    const job: any = d.jobId ? await this.db.jobs.findOne({ _id: d.jobId, userId }).select('title company').lean() : null;
    const parent: any = d.parentId ? await this.db.resumes.findOne({ _id: d.parentId, userId, deletedAt: null }).select('name').lean() : null;
    const n = row.usedIn.filter((u) => u.label.startsWith('Application')).length;
    const file = has(['cv', 'upload'])(row);
    const of = `${docId}/export?format=`;
    const downloads: Array<{ label: string; path: string }> = {
      resume: ['pdf', 'docx', 'txt'].map((x) => ({ label: x.toUpperCase(), path: `/resumes/versions/${of}${x}` })),
      cv: [{ label: 'Original file', path: `/resumes/${docId}/file` }],
      letter: d.type === 'cover_letter' ? ['pdf', 'docx'].map((x) => ({ label: x.toUpperCase(), path: `/application-documents/${of}${x}` })) : [],
      upload: [{ label: 'File', path: `/career-documents/${docId}/file` }],
      text: ['pdf', 'docx', 'md'].map((x) => ({ label: x.toUpperCase(), path: `/presence/${of}${x}` })),
      review: ['pdf', 'docx', 'md'].map((x) => ({ label: x.toUpperCase(), path: `/journal/reviews/${of}${x}` })),
      proposal: ['pdf', 'docx'].map((x) => ({ label: x.toUpperCase(), path: `/freelance/${docId}/proposal/export?format=${x}` })),
    }[kind];
    const warn = [
      n && `${plural(n, 'application')} ${n === 1 ? 'uses' : 'use'} it. Applications you confirmed as sent keep their own copy; one that is not sent yet loses this file.`,
      row.usedIn.some((u) => u.label.startsWith('Proof')) && 'A record that uses it as proof loses that proof.',
      row.usedIn.some((u) => u.label.startsWith('Contract')) && 'The client project keeps the date of the contract, not the file.',
      file ? 'The file and all its versions are removed from this computer.' : null,
      kind === 'cv' && 'What you imported from it stays in your profile.',
    ].filter((x): x is string => !!x);
    return {
      ...row,
      // Only the first letters are needed on a screen; the file itself has everything.
      text: text.slice(0, PREVIEW),
      cut: text.length > PREVIEW,
      shown: shown?.version ?? row.version,
      mime: d.mime ?? null,
      fileName: d.fileName ?? null,
      category: kind === 'upload' ? d.category : null,
      assistant: kind === 'upload' ? { on: d.indexInKnowledgeBase !== false, readable: !!d.text?.trim() } : null,
      createdAt: d.createdAt,
      madeFrom: this.madeFrom(kind, d, job, parent),
      storedAt: file ? `${config().STORAGE_DIR.replace(/\/$/, '')}/${kind === 'cv' ? 'resumes' : 'documents'}` : 'The CareerOS database',
      history: versions,
      downloads,
      open: { resume: `/resume-studio?version=${docId}`, cv: '/resume-studio', letter: `/resume-studio?doc=${docId}`, upload: null, text: `/brand?text=${docId}`, review: `/reviews?open=${docId}`, proposal: `/freelance?lead=${docId}` }[kind],
      remove:
        kind === 'proposal'
          ? { path: null, why: 'A proposal belongs to its lead. Change or delete it there.', warnings: [] }
          : { path: { resume: `/resumes/${docId}?confirm=true`, cv: `/resumes/${docId}`, letter: `/application-documents/${docId}`, upload: `/career-documents/${docId}`, text: `/presence/${docId}`, review: `/journal/reviews/${docId}` }[kind], why: null, warnings: warn },
    };
  }

  /** Where the content came from, as it is recorded. */
  private madeFrom(kind: LibraryKind, d: any, job: any, parent: any): Use[] {
    const out: Use[] = [];
    if (kind === 'upload' || kind === 'cv') out.push({ label: 'A file you uploaded', href: null });
    if (kind === 'resume') {
      const n = ['experienceIds', 'projectIds', 'educationIds', 'certificationIds'].reduce((k, f) => k + (d.content?.[f]?.length ?? 0), 0);
      out.push({ label: `${plural(n, 'entry', 'entries')} of your Career profile`, href: '/profile' });
      if (parent) out.push({ label: `Resume “${parent.name}”`, href: `/resume-studio?version=${parent._id}` });
    }
    if (kind === 'letter') out.push({ label: 'Your confirmed profile and achievements', href: '/profile' });
    if (kind === 'text') out.push({ label: `${plural(d.sources?.length ?? 0, 'record')} of yours, named beside the text`, href: `/brand?text=${d._id}` });
    if (kind === 'review') out.push({ label: `${plural(d.sources?.length ?? 0, 'record')} from ${d.from ?? 'the start'} to ${d.to ?? 'today'}`, href: `/reviews?open=${d._id}` });
    if (kind === 'proposal') out.push({ label: 'What you wrote for this lead', href: `/freelance?lead=${d._id}` });
    if (job) out.push({ label: `Job: ${[job.title, job.company].filter(Boolean).join(' at ')}`, href: `/job/${job._id}` });
    if (d.generatedBy && !['template', 'rules'].includes(d.generatedBy)) out.push({ label: `Worded by ${d.generatedBy}`, href: null });
    return out;
  }

  /** The current version first. */
  private versions(kind: LibraryKind, d: any, row: LibraryRow): Version[] {
    const now: Version = { version: row.version, at: d.updatedAt ?? null, note: null, current: true, file: kind === 'upload' ? `/career-documents/${d._id}/file` : kind === 'cv' ? `/resumes/${d._id}/file` : null };
    const back = (xs: any[], at: (x: any) => Date | null, note: (x: any) => string | null = () => null): Version[] => xs.map((x, i) => ({ version: row.version - (xs.length - i), at: at(x), note: note(x), current: false, file: null })).reverse();
    switch (kind) {
      case 'resume': {
        // The last entry of the history is the resume as it is now.
        const h: any[] = d.history ?? [];
        return [{ ...now, note: h.at(-1)?.note ?? null }, ...back(h.slice(0, -1), (x) => x.at, (x) => x.note)];
      }
      case 'letter':
        return [now, ...back(d.previousVersions ?? [], (x) => x.at)];
      case 'upload':
        return [now, ...[...(d.previousVersions ?? [])].reverse().map((v: any) => ({ version: v.version, at: v.at, note: v.fileName, current: false, file: `/career-documents/${d._id}/file?version=${v.version}` }))];
      case 'text':
        return [now, ...[...(d.versions ?? [])].reverse().map((v: any) => ({ version: v.version, at: v.at, note: null, current: false, file: null }))];
      case 'review':
        return [now, ...back(d.versions ?? [], (x) => x.at)];
      case 'proposal':
        return [...(d.versions ?? [])].reverse().map((v: any) => ({ version: v.v, at: v.at, note: v.v === d.sentVersion ? 'Sent to the client' : null, current: v.v === d.version, file: `/freelance/${d._id}/proposal/export?format=pdf&v=${v.v}` }));
      default:
        return [now];
    }
  }

  private async oldText(userId: string, kind: LibraryKind, d: any, version: number): Promise<string> {
    const at = (xs: any[], row: number) => xs[xs.length - (row - version)];
    switch (kind) {
      case 'resume': {
        const h: any[] = d.history ?? [];
        const old = at(h.slice(0, -1), d.version ?? 1);
        return this.textOf(userId, kind, { content: old?.content, facts: old?.facts ?? d.facts });
      }
      case 'letter':
        return this.textOf(userId, kind, { content: at(d.previousVersions ?? [], d.version ?? 1)?.content });
      case 'upload': {
        // Only the newest text is kept in the database; an older file is read again.
        const old: any = await this.db.documents.findOne({ _id: d._id, userId }).select('previousVersions.version previousVersions.storagePath').lean();
        const path = old?.previousVersions?.find((v: any) => v.version === version)?.storagePath;
        if (!path) return '';
        try {
          const buf = await this.storage.read(path);
          const type = sniffDocument(buf);
          return type ? (await extractText(buf, type)).text : buf.toString('utf8');
        } catch {
          return '';
        }
      }
      case 'text':
        return (d.versions ?? []).find((v: any) => v.version === version)?.text ?? '';
      case 'review':
        return withoutMarks(at(d.versions ?? [], (d.versions?.length ?? 0) + 1)?.text ?? '');
      case 'proposal': {
        const v = (d.versions ?? []).find((x: any) => x.v === version);
        return this.textOf(userId, kind, { title: d.title, client: d.client, proposal: v?.text, plan: v?.plan });
      }
      default:
        return '';
    }
  }
}

@ApiTags('documents')
@Controller('library')
export class LibraryController {
  constructor(private readonly svc: LibraryService) {}
  @TokenScope('read')
  @Get()
  list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(libraryQuery)) q: z.infer<typeof libraryQuery>) {
    return this.svc.list(u.id, q.q);
  }
  @TokenScope('read')
  @Get(':kind/:id')
  detail(@CurrentUser() u: AuthUser, @Param('kind', new ZodPipe(kindSchema)) kind: LibraryKind, @Param('id', ObjectIdPipe) docId: string, @Query(new ZodPipe(versionQuery)) q: { version?: number }) {
    return this.svc.detail(u.id, kind, docId, q.version);
  }
}
