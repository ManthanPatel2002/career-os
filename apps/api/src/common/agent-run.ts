/**
 * The record of agent work. A run is open while the work happens; every model call made meanwhile is added to it, so the
 * activity list shows which prompt version and provider were behind a result. Questions, answers and documents are never stored.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { CallHandler, ExecutionContext, HttpException, Injectable, Logger, NestInterceptor, SetMetadata, UseInterceptors, applyDecorators } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AgentKey, ToolLevel, UsageRecord } from '@careeros/ai';
import { Observable } from 'rxjs';
import { DbService } from '../database/database.module';

export interface RunStep {
  agent: string;
  tool: string;
  level: ToolLevel;
  ok: boolean;
  attempts: number;
  ms: number;
  items?: number;
  error?: string;
}
export interface OpenRun {
  userId: string;
  trigger: 'chat' | 'page';
  task: string;
  agents: string[];
  routedBy: 'rules' | 'model' | 'page';
  steps: RunStep[];
  models: Array<{ task: string; prompt?: string | null; providerId: string; model: string; ok: boolean; ms: number; tokens: number }>;
  warnings: string[];
  entityId?: string;
  startedAt: number;
}

const current = new AsyncLocalStorage<OpenRun>();

/** Called for each model call; does nothing outside a run. */
export function noteModelCall(u: UsageRecord) {
  current.getStore()?.models.push({ task: u.task, prompt: u.prompt, providerId: u.providerId, model: u.model, ok: u.ok, ms: u.latencyMs, tokens: u.inputTokens + u.outputTokens });
}

/** Work that is one step of the open run: it is listed with its name, time and result. Outside a run it is only done. */
export async function agentStep<T>(agent: string, tool: string, fn: () => Promise<T>, level: ToolLevel = 'read'): Promise<T> {
  const run = current.getStore();
  const t0 = Date.now();
  const note = (ok: boolean, error?: string) => run && run.steps.length < 200 && run.steps.push({ agent, tool, level, ok, attempts: 1, ms: Date.now() - t0, ...(error ? { error } : {}) });
  try {
    const out = await fn();
    note(true);
    return out;
  } catch (e) {
    note(false, String((e as Error).message ?? e).slice(0, 200));
    throw e;
  }
}

@Injectable()
export class AgentRuns {
  private readonly log = new Logger('AgentRuns');
  constructor(private readonly db: DbService) {}

  open(r: Pick<OpenRun, 'userId' | 'trigger' | 'task' | 'agents'> & Partial<OpenRun>): OpenRun {
    return { routedBy: 'page', steps: [], models: [], warnings: [], startedAt: Date.now(), ...r };
  }

  within<T>(run: OpenRun, fn: () => T): T {
    return current.run(run, fn);
  }

  /** `partial`: a lookup failed, or a model was asked and failed, but there still was a result. */
  async close(run: OpenRun, error?: unknown) {
    const { startedAt, ...rest } = run;
    const modelFailed = run.models.length > 0 && !run.models.some((m) => m.ok);
    const status = error ? 'failed' : run.steps.some((s) => !s.ok) || modelFailed ? 'partial' : 'ok';
    try {
      await this.db.agentRuns.create({ ...rest, status, ms: Date.now() - startedAt, error: error ? String((error as Error).message ?? error).slice(0, 300) : undefined });
    } catch (e) {
      this.log.warn(`run not recorded: ${(e as Error).message}`);
    }
  }

  async track<T>(meta: Parameters<AgentRuns['open']>[0], fn: () => Promise<T>): Promise<T> {
    const run = this.open(meta);
    try {
      const out = await this.within(run, fn);
      await this.close(run);
      return out;
    } catch (e) {
      await this.close(run, e);
      throw e;
    }
  }
}

const TASK = 'agent-task';

@Injectable()
export class AgentTaskInterceptor implements NestInterceptor {
  private readonly runs: AgentRuns;
  constructor(
    private readonly reflector: Reflector,
    db: DbService,
  ) {
    this.runs = new AgentRuns(db);
  }
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const t = this.reflector.get<{ agent: AgentKey; task: string } | undefined>(TASK, ctx.getHandler());
    const req = ctx.switchToHttp().getRequest();
    if (!t || !req.user) return next.handle();
    const ids = [req.params?.id, req.params?.jobId, req.body?.jobId];
    const run = this.runs.open({ userId: req.user.id, trigger: 'page', task: t.task, agents: [t.agent], entityId: ids.find((x) => typeof x === 'string' && /^[a-f0-9]{24}$/.test(x)) });
    return new Observable((sub) =>
      this.runs.within(run, () => {
        let value: unknown;
        const s = next.handle().subscribe({
          next: (v) => (value = v),
          // A request that was refused as incomplete is not agent work.
          error: (e) => void (run.models.length || !(e instanceof HttpException && e.getStatus() < 500) ? this.runs.close(run, e) : Promise.resolve()).finally(() => sub.error(e)),
          complete: () =>
            void this.runs.close(run).finally(() => {
              sub.next(value);
              sub.complete();
            }),
        });
        return () => s.unsubscribe();
      }),
    );
  }
}

/** Marks an endpoint as one agent's work, so it appears in the activity list. */
export const AgentTask = (agent: AgentKey, task: string) => applyDecorators(SetMetadata(TASK, { agent, task }), UseInterceptors(AgentTaskInterceptor));
