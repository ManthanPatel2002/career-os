import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai';
import { EvidenceModule } from '../evidence/evidence';
import { ProfileModule } from '../profile/profile';
import { StorageService } from '../storage/storage.service';
import { ResumeChecks, ResumeChecksController } from './checks';
import { ResumeDrafts } from './drafts';
import { ResumeExports, ResumeExportsController } from './exports';
import { ResumeFiles, ResumeFilesController } from './files';
import { ResumeController, ResumeService } from './resume';
import { Spelling } from './spelling';
import { ResumeTailoring, ResumeTailoringController } from './tailoring';
import { ResumeSuggestions, ResumeSuggestionsController } from './suggestions';

@Module({
  imports: [ProfileModule, AiModule, EvidenceModule],
  providers: [ResumeService, ResumeDrafts, ResumeFiles, ResumeExports, ResumeChecks, ResumeSuggestions, ResumeTailoring, Spelling, StorageService],
  controllers: [ResumeFilesController, ResumeExportsController, ResumeChecksController, ResumeSuggestionsController, ResumeTailoringController, ResumeController],
  exports: [ResumeService, ResumeDrafts, ResumeFiles, ResumeExports, ResumeChecks, ResumeSuggestions, ResumeTailoring, StorageService],
})
export class ResumeModule {}
