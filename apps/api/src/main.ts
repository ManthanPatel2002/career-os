import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { config } from './config';
import { AutomationScheduler } from './modules/automation/automation';
import { MatchingService } from './modules/matching/matching';

export async function createApp() {
  const cfg = config();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: cfg.NODE_ENV === 'test' ? ['error'] : ['log', 'warn', 'error'] });
  app.set('trust proxy', 'loopback');
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '1mb' });
  app.enableCors({ origin: cfg.WEB_ORIGIN.split(','), credentials: true });
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  if (cfg.NODE_ENV !== 'production') {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('CareerOS API').setVersion('0.1.0').addCookieAuth('cos_session').build());
    SwaggerModule.setup('api/docs', app, doc);
  }
  return app;
}

async function bootstrap() {
  const cfg = config();
  const app = await createApp();
  await app.listen(cfg.API_PORT, cfg.API_HOST);
  Logger.log(`CareerOS API on http://${cfg.API_HOST}:${cfg.API_PORT}/api/v1 (docs: /api/docs)`, 'Bootstrap');
  await app.get(AutomationScheduler).start({ worker: cfg.RUN_WORKER_IN_API });
  // Runs behind the first requests; until it finishes, older scores are shown.
  app.get(MatchingService).refreshOutdated().catch((e: Error) => Logger.error(`Re-scoring failed: ${e.message}`, 'Bootstrap'));
}

if (require.main === module) {
  bootstrap().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
