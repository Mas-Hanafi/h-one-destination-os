import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import express from 'express';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.ts';

function loadEnvIfPresent() {
  const candidates = [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')];
  for (const envPath of candidates) {
    if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
      try {
        process.loadEnvFile(envPath);
      } catch {
        // Ignore optional local .env errors
      }
      break;
    }
  }
}

let cachedServerPromise: Promise<ReturnType<typeof express>> | null = null;

async function getServer() {
  if (!cachedServerPromise) {
    cachedServerPromise = (async () => {
      loadEnvIfPresent();
      const expressApp = express();
      const app = await NestFactory.create(AppModule, new ExpressAdapter(expressApp), {
        rawBody: true,
      });
      app.enableCors({ origin: true, credentials: true });
      app.setGlobalPrefix('api/v1');

      const swaggerConfig = new DocumentBuilder()
        .setTitle('H One Destination OS API')
        .setDescription('The Open Operating System for Attractions (AGPL-3.0)')
        .setVersion('0.1.0')
        .addBearerAuth()
        .build();
      const document = SwaggerModule.createDocument(app, swaggerConfig);
      SwaggerModule.setup('api/docs', app, document);

      await app.init();
      return expressApp;
    })();
  }
  return cachedServerPromise;
}

export default async function handler(req: express.Request, res: express.Response) {
  const server = await getServer();
  return server(req, res);
}
