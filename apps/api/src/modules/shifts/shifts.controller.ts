import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DEMO_THEME_PARK_IDS } from '../catalog/catalog.service.ts';
import { ShiftsService } from './shifts.service.ts';

@ApiTags('Shifts & Blind Closing')
@Controller('shifts')
export class ShiftsController {
  constructor(private readonly shiftsService: ShiftsService) {}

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
  @ApiOperation({ summary: 'Finance/Manager reconciliation view showing Expected vs Actual Variance' })
  getReconciliation(
    @Param('shiftId') shiftId: string,
    @Query('organizationId') organizationId = DEMO_THEME_PARK_IDS.organizationId,
  ) {
    return this.shiftsService.getManagerReconciliationView(organizationId, shiftId);
  }
}
