import { Controller, Get } from '@nestjs/common';
import { DatabaseService } from '../common/database.service.ts';

@Controller('health')
export class HealthController {
  constructor(private readonly databaseService: DatabaseService) {}

  @Get()
  async check() {
    const db = await this.databaseService.checkHealth();
    return {
      status: db.healthy ? 'ok' : 'degraded',
      service: 'h-one-destination-os-api',
      database: db,
      timestamp: new Date().toISOString(),
    };
  }
}
