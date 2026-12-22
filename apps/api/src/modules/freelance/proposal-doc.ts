/** A freelance proposal as a file. Kept apart from the services, because the email module attaches it too. */
import { NotFoundException } from '@nestjs/common';
import { markdownBlocks, renderDocDocx, renderDocPdf, type PlainDocument } from '@careeros/document-engine';
import { emptyPlan, proposalDocument, type ProposalPlan } from '@careeros/shared';
import type { DbService } from '../../database/database.module';

export interface ProposalVersion {
  v: number;
  at: Date | null;
  text: string;
  plan: ProposalPlan;
}
const clean = (p: any): ProposalPlan => ({ ...emptyPlan(), ...(p ?? {}), scope: { ...emptyPlan().scope, ...(p?.scope ?? {}) } });
export const planOf = (x: any) => clean(x?.plan);

/** One version of a lead's proposal: the current one, or an earlier one that was kept. */
export function proposalVersion(x: any, v?: number): ProposalVersion | null {
  const kept = (n: number) => (x.versions ?? []).find((o: any) => o.v === n);
  if (v === undefined || v === (x.version ?? 0)) return { v: x.version ?? 0, at: kept(x.version)?.at ?? x.updatedAt ?? null, text: x.proposal ?? '', plan: planOf(x) };
  const old = kept(v);
  return old ? { v, at: old.at, text: old.text ?? '', plan: clean(old.plan) } : null;
}

export async function loadProposal(db: DbService, userId: string, id: string, v?: number) {
  const x: any = await db.freelance.findOne({ _id: id, userId }).lean();
  if (!x) throw new NotFoundException('Project not found');
  const version = proposalVersion(x, v);
  if (!version) throw new NotFoundException('This version is no longer kept.');
  return { x, version };
}

const fileName = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60).toLowerCase() || 'proposal';

export async function proposalFile(x: any, p: ProposalVersion, format: 'pdf' | 'docx', by?: string | null) {
  const d = proposalDocument({ title: x.title, client: x.client, text: p.text, plan: p.plan });
  const doc: PlainDocument = {
    title: `Proposal: ${x.title}`,
    subtitle: [x.client ? `For ${x.client}` : null, by ? `From ${by}` : null, p.at ? new Date(p.at).toISOString().slice(0, 10) : null].filter(Boolean).join(' · '),
    blocks: [
      ...markdownBlocks(d.text),
      ...d.sections.flatMap((s) => [
        { kind: 'heading' as const, level: 2 as const, text: s.title },
        ...(s.text ? [{ kind: 'paragraph' as const, text: s.text }] : []),
        ...(s.points?.length ? [{ kind: 'bullets' as const, items: s.points }] : []),
      ]),
      ...(d.milestones.length || d.total
        ? [
            { kind: 'heading' as const, level: 2 as const, text: d.milestones.length ? 'Milestones and payments' : 'Price' },
            { kind: 'table' as const, head: ['Milestone', 'Due', 'Payment'], rows: [...d.milestones.map((m) => [m.title, m.due, m.payment]), ...(d.total ? [['Total, without tax', '', d.total]] : [])], right: [2] },
          ]
        : []),
    ],
  };
  const buf = format === 'pdf' ? await renderDocPdf(doc) : await renderDocDocx(doc);
  return { buf, name: `proposal-${fileName(x.title)}-v${p.v}.${format}`, mime: format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
}
