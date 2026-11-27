import { Controller, Get, Inject } from '@nestjs/common';
import {
  SWITCH_KEY,
  SwitchKey,
} from '@vendor/infrastructure/crypto/switch-keys';

/** Clé publique du switch : lue par Keycloak (private_key_jwt) et par les participants (signature des webhooks). */
@Controller('.well-known')
export class JwksController {
  constructor(@Inject(SWITCH_KEY) private readonly key: SwitchKey) {}

  @Get('jwks.json')
  jwks() {
    return { keys: [this.key.publicJwk] };
  }
}
