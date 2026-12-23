import { Injectable } from '@nestjs/common';
import { hideContacts, readPost, withAi, type PostContext, type PostReading } from '@careeros/shared';
import { detectInjection, hiringPostPrompt, hiringPostSchema } from '@careeros/ai';
import { agentStep } from '../../common/agent-run';
import { AiService } from '../ai/ai';

export interface ReadResult {
  reading: PostReading;
  readBy: 'rules' | 'rules+ai';
  /** The model that helped, if one did. */
  providerId: string | null;
  warnings: string[];
}

/** Sentences in a post that try to steer a program. "Send resume to …" is what every hiring post says, so it is not one. */
export const postInstructions = (text: string): string[] => detectInjection(text).filter((p) => !p.startsWith('send '));

/** Reads a post: rules first, always. A model you connected may fill gaps, and only with words that stand in the post. */
@Injectable()
export class PostReader {
  constructor(private readonly ai: AiService) {}

  async read(userId: string, text: string, ctx: PostContext = {}, opts: { ai?: boolean } = {}): Promise<ReadResult> {
    const warnings: string[] = [];
    let reading = await agentStep('hiring_posts', 'posts.classify', async () => readPost(text, ctx), 'prepare');
    let readBy: ReadResult['readBy'] = 'rules';
    let providerId: string | null = null;
    if (opts.ai !== false && (await this.ai.canRun(userId, false))) {
      try {
        const r = await agentStep('hiring_posts', 'posts.extract', () => this.ai.structured(userId, { task: 'hiring_post_extraction', messages: hiringPostPrompt(hideContacts(text)), containsPersonalData: false, temperature: 0 }, hiringPostSchema), 'prepare');
        const checked = withAi(reading, r.data as Parameters<typeof withAi>[1], text);
        providerId = r.response.providerId;
        readBy = 'rules+ai';
        reading = checked.reading;
        if (checked.refused) warnings.push(`${checked.refused} ${checked.refused === 1 ? 'value' : 'values'} from the AI model ${checked.refused === 1 ? 'was' : 'were'} not used, because the post does not say so.`);
      } catch (e) {
        warnings.push(`The AI model gave no usable answer, so the rules read the post alone (${(e as Error).message.slice(0, 120)}).`);
      }
    }
    return { reading, readBy, providerId, warnings };
  }
}
