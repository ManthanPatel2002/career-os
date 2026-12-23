import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai';
import { EvidenceModule } from '../evidence/evidence';
import { ProfileModule } from '../profile/profile';
import { StorageService } from '../storage/storage.service';
import { ResumeChecks, ResumeChecksController } from './checks';
import { ResumeDrafts } from './drafts';
import { ResumeFiles, ResumeFilesController } from './files';
import { ResumeController, ResumeService } from './resume';
import { Spelling } from './spelling';

@Module({
  imports: [ProfileModule, AiModule, EvidenceModule],
  providers: [ResumeService, ResumeDrafts, ResumeFiles, ResumeChecks, Spelling, StorageService],
  controllers: [ResumeFilesController, ResumeChecksController, ResumeController],
  exports: [ResumeService, ResumeDrafts, ResumeFiles, ResumeChecks, StorageService],
})
export class ResumeModule {}
