import { Controller, HttpCode, NotImplementedException, Post } from '@nestjs/common';
import { AuditAction, OperatorAuth } from '../../auth';

/** Actions back-office sur les cycles (la clôture est branchée en Task 14). */
@Controller('v1/admin/cycles')
export class AdminCyclesController {
  @Post('close')
  @HttpCode(202)
  @OperatorAuth('ops-settlement')
  @AuditAction('cycles.close')
  close() {
    throw new NotImplementedException('cycle close not wired yet');
  }
}
