import * as pulumi from '@pulumi/pulumi';
import * as random from '@pulumi/random';
import * as types from '../types';

import { BaseComponent } from '../base/BaseComponent';
import { VaultSecret } from '../vault/VaultSecret';
import { getComponentResourceType } from '../base/helpers';

export interface RandomPasswordArgs extends types.WithVaultInfo {
  /** When a new value is generated:
   *  - `'monthly'` / `'yearly'`: on the calendar boundary.
   *  - `true`: on every deployment, so a leaked value is cleared by redeploying.
   *  - `false` / omitted: never - the value is stable for the life of the resource. */
  policy?: pulumi.Input<'monthly' | 'yearly' | boolean>;
  length?: pulumi.Input<number>;
  options?: {
    lower?: pulumi.Input<boolean>;
    upper?: pulumi.Input<boolean>;
    numeric?: pulumi.Input<boolean>;
    special?: pulumi.Input<boolean>;
  };
}

export class RandomPassword extends BaseComponent<RandomPasswordArgs> {
  public readonly value: pulumi.Output<string>;

  constructor(
    name: string,
    args: RandomPasswordArgs = { length: 50, policy: 'yearly' },
    opts?: pulumi.ComponentResourceOptions,
  ) {
    super(getComponentResourceType('RandomPassword'), name, args, opts);
    const { vaultInfo } = args;
    const keepKey = this.generateKeepKey();
    const options = args.options || {
      lower: true,
      upper: true,
      numeric: true,
      special: true,
    };

    const randomPass = new random.RandomPassword(
      name,
      {
        keepers: { keepKey },
        length: args.length || 50,
        minLower: 2,
        minUpper: 2,
        minNumeric: 2,
        minSpecial: options.special ? 2 : 0,
        ...options,
        //Exclude some special characters that are not accepted by XML and SQLServer.
        overrideSpecial: options.special == false ? '' : '#%&*+-/:<>?^_|~',
      },
      { ...opts, parent: this },
    );

    if (vaultInfo) {
      new VaultSecret(
        name,
        { vaultInfo, value: randomPass.result, contentType: 'RandomPassword' },
        { dependsOn: randomPass, parent: this },
      );
    }

    this.value = randomPass.result;
    this.registerOutputs();
  }

  public getOutputs() {
    return {
      value: this.value,
    };
  }
  private generateKeepKey() {
    return this.args.policy === 'monthly'
      ? `${new Date().getMonth()}.${new Date().getFullYear()}`
      : this.args.policy === 'yearly'
        ? `${new Date().getFullYear()}`
        : // A keeper that differs on every run, so each deployment replaces the value.
          // shortcut: a standalone `preview` prints a different value than the `up` that
          // follows it, because each is its own process. Harmless - only `up` applies -
          // but swap this for a CI run id if a preview ever has to match its apply.
          this.args.policy === true
          ? `${Date.now()}`
          : this.name;
  }
}
