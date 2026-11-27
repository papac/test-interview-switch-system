import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { ParticipantsModule } from '@app/participants';
import { CYCLE_GATE } from './core/application/ports/cycle-gate.port';
import { CYCLE_REPOSITORY } from './core/application/ports/cycle-repository.port';
import { SETTLEMENT_FILE_STORE } from './core/application/ports/settlement-file-store.port';
import { EnsureOpenCycleService } from './core/application/services/ensure-open-cycle.service';
import { ProvisionCycleService } from './core/application/services/provision-cycle.service';
import { cyclesProviders } from './cycles.provider';

@Module({
  imports: [CqrsModule, ParticipantsModule],
  providers: cyclesProviders,
  exports: [
    CYCLE_REPOSITORY,
    CYCLE_GATE,
    SETTLEMENT_FILE_STORE,
    ProvisionCycleService,
    EnsureOpenCycleService,
  ],
})
export class CyclesModule {}
