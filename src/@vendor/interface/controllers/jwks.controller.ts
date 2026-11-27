import { Controller, Get, Inject } from '@nestjs/common';
import {
  SWITCH_KEY,
  SwitchKey,
} from '@vendor/infrastructure/crypto/switch-keys';

/**
 * Publie la clé publique du switch. Keycloak s'en sert pour authentifier le
 * switch, et les participants pour vérifier les webhooks.
 */
@Controller('.well-known')
export class JwksController {
  constructor(@Inject(SWITCH_KEY) private readonly key: SwitchKey) {}

  @Get('jwks.json')
  jwks() {
    return { keys: [this.key.publicJwk] };
  }
}
