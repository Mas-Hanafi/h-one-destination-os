import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DEMO_THEME_PARK_IDS } from '@hone/domain';
import { RequirePermission, ScopedRbacGuard } from '../auth/rbac.guard.ts';
import { CapacityService } from './capacity.service.ts';

@ApiTags('Capacity & Daily Quotas')
@Controller('capacity')
export class CapacityController {
  constructor(private readonly capacityService: CapacityService) {}

  @Get('availability')
  @ApiOperation({ summary: 'Check remaining daily capacity for a destination/product/attraction' })
  getAvailability(
    @Query('organizationId') organizationId = DEMO_THEME_PARK_IDS.organizationId,
    @Query('destinationId') destinationId = DEMO_THEME_PARK_IDS.destinationId,
    @Query('visitDate') visitDate = '2026-12-05',
  ) {
    return this.capacityService.getAvailability({
      organizationId,
      destinationId,
      scopeType: 'DESTINATION',
      scopeId: destinationId,
      visitDate,
    });
  }

  @Post('quota')
  @ApiBearerAuth()
  @UseGuards(ScopedRbacGuard)
  @RequirePermission('capacity:write')
  @ApiOperation({ summary: 'Update daily quota capacity (requires capacity:write permission)' })
  setQuota(
    @Body()
    body: {
      organizationId?: string;
      destinationId?: string;
      visitDate: string;
      totalCapacity: number;
    },
  ) {
    const orgId = body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId;
    const destId = body.destinationId ?? DEMO_THEME_PARK_IDS.destinationId;
    return this.capacityService.setQuota({
      organizationId: orgId,
      destinationId: destId,
      scopeType: 'DESTINATION',
      scopeId: destId,
      visitDate: body.visitDate,
      totalCapacity: body.totalCapacity,
    });
  }
}
