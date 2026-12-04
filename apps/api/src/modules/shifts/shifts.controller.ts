import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission, ScopedRbacGuard } from '../auth/rbac.guard.ts';
import { DEMO_THEME_PARK_IDS } from '../catalog/catalog.service.ts';
import { ShiftsService } from './shifts.service.ts';

@ApiTags('Shifts & Blind Closing')
@Controller('shifts')
export class ShiftsController {
  constructor(private readonly shiftsService: ShiftsService) {}

  @Get()
  @ApiBearerAuth()
  @UseGuards(ScopedRbacGuard)
  @RequirePermission('finance:read')
  @ApiOperation({ summary: 'List shifts with Expected vs Actual variance for Finance/Manager' })
  listShifts(@Query('organizationId') organizationId = DEMO_THEME_PARK_IDS.organizationId) {
    return { shifts: this.shiftsService.listManagerShifts(organizationId) };
  }

  @Post('open')
  @ApiOperation({ summary: 'Open cashier POS shift with opening cash float' })
  openShift(
    @Body()
    body: {
      organizationId?: string;
      destinationId?: string;
      outletId: string;
      cashierUserId: string;
      openingFloatMinor: number;
    },
  ) {
    return this.shiftsService.openShift({
      organizationId: body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId,
      destinationId: body.destinationId ?? DEMO_THEME_PARK_IDS.destinationId,
      outletId: body.outletId,
      cashierUserId: body.cashierUserId,
      openingFloatMinor: body.openingFloatMinor,
    });
  }

  @Post(':shiftId/blind-close')
  @ApiOperation({
    summary: 'Submit cashier blind cash count (expectedCashMinor never exposed to cashier)',
  })
  blindClose(
    @Param('shiftId') shiftId: string,
    @Body() body: { organizationId?: string; actualCashMinor: number },
  ) {
    return this.shiftsService.submitBlindClosing({
      organizationId: body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId,
      shiftId,
      actualCashMinor: body.actualCashMinor,
    });
  }

  @Get(':shiftId/reconciliation')
  @ApiBearerAuth()
  @UseGuards(ScopedRbacGuard)
  @RequirePermission('finance:read')
  @ApiOperation({ summary: 'Finance/Manager reconciliation view showing Expected vs Actual Variance' })
  getReconciliation(
    @Param('shiftId') shiftId: string,
    @Query('organizationId') organizationId = DEMO_THEME_PARK_IDS.organizationId,
  ) {
    return this.shiftsService.getManagerReconciliationView(organizationId, shiftId);
  }

  @Post(':shiftId/approve')
  @ApiBearerAuth()
  @UseGuards(ScopedRbacGuard)
  @RequirePermission('shift:approve')
  @ApiOperation({ summary: 'Finance/Manager approves blind-closed shift reconciliation' })
  approveShift(
    @Param('shiftId') shiftId: string,
    @Body() body: { organizationId?: string; managerUserId: string },
  ) {
    return this.shiftsService.approveShift({
      organizationId: body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId,
      shiftId,
      managerUserId: body.managerUserId,
    });
  }
}
