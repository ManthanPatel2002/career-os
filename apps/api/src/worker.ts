import 'reflect-metadata';
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DOMAIN_MODULES } from './app.module';
import { AutomationScheduler } from './modules/automation/automation';

@Module({ imports: DOMAIN_MODULES })
class WorkerModule {}

/** Standalone automation worker (use with RUN_WORKER_IN_API=false). */
async function main() {
  const app = await NestFactory.createApplicationContext(WorkerModule, { logger: ['log', 'warn', 'error'] });
  app.enableShutdownHooks();
  await app.get(AutomationScheduler).start({ worker: true });
  Logger.log('CareerOS worker running', 'Worker');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
