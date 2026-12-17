import * as pulumi from '@pulumi/pulumi';

import { SecretItemArgs, VaultSecret } from './VaultSecret';

import { BaseComponent } from '../base';
import { WithVaultInfo } from '../types';
import { getComponentResourceType } from '../base/helpers';

export type VaultSecretResult = {
  id: pulumi.Output<string>;
  vaultUrl: pulumi.Output<string>;
  version: pulumi.Output<string>;
};

export interface VaultSecretsArgs extends Required<WithVaultInfo> {
  secrets: { [key: string]: SecretItemArgs };
}

export class VaultSecrets extends BaseComponent<VaultSecretsArgs> {
  public readonly results: {
    [key: string]: VaultSecretResult;
  } = {};

  constructor(name: string, args: VaultSecretsArgs, opts?: pulumi.ComponentResourceOptions) {
    // Secret-mark every caller value before the map becomes a component input.
    const secrets = Object.fromEntries(
      Object.entries(args.secrets).map(([key, item]) => [
        key,
        item.value == null ? item : { ...item, value: pulumi.secret(item.value) },
      ]),
    );
    super(getComponentResourceType('VaultSecrets'), name, { ...args, secrets }, opts);

    Object.keys(secrets).forEach((key) => {
      console.log(`Creating secret ${key} into Key Vault of ${name}`);

      const secret = new VaultSecret(
        key.includes(name) ? key : `${name}-${key}`,
        {
          ...secrets[key],
          vaultInfo: args.vaultInfo,
        },
        { ...this.childOpts, parent: this, retainOnDelete: this.opts?.retainOnDelete ?? true },
      );

      this.results[key] = {
        id: secret.id,
        vaultUrl: secret.vaultUrl,
        version: secret.version,
      };
    });

    this.registerOutputs();
  }

  public getOutputs() {
    return this.results;
  }
}
