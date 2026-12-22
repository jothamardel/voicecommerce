import 'dotenv/config';
import 'reflect-metadata';
import fs from 'fs';
import path from 'path';
import type { Request, Response, NextFunction } from 'express';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { appConfig } from './config';
import { VoiceWsServer } from './twilio/voice-ws.server';

async function bootstrap() {
  process.env.DATABASE_URL ||= 'file:./dev.db';
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  app.set('trust proxy', 1);
  app.enableCors({ origin: true });

  // Serve the compiled React/Vite frontend from dist/public on the same port.
  const publicDir = path.resolve(__dirname, 'public');
  if (fs.existsSync(publicDir)) {
    app.useStaticAssets(publicDir);
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (
        req.method === 'GET' &&
        !req.path.startsWith('/api') &&
        !req.path.startsWith('/twiml') &&
        !req.path.startsWith('/ws')
      ) {
        return res.sendFile(path.join(publicDir, 'index.html'));
      }
      return next();
    });
  }

  // Mount raw `ws` ConversationRelay server directly on NestJS's HTTP server.
  const voiceWs = app.get(VoiceWsServer);
  voiceWs.attach(app.getHttpServer());

  const port = appConfig.port();
  await app.listen(port, '0.0.0.0');

  const modeSummary = [
    `Twilio=${appConfig.twilioLive() ? 'LIVE' : 'SIMULATED'}`,
    `LLM=${appConfig.aiLive() ? appConfig.openai().model : 'OFFLINE-FALLBACK'}`,
    `SigCheck=${appConfig.validateSignature() ? 'ON' : 'OFF'}`,
  ].join(' · ');
  logger.log(`VoiceCommerce listening on http://localhost:${port} (${modeSummary})`);
}

bootstrap();
