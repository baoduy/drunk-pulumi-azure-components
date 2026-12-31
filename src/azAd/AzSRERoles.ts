import * as pulumi from '@pulumi/pulumi';
import { BaseComponent } from '../base';
import { getComponentResourceType } from '../base/helpers';
import * as types from '../types';

/** An Azure subscription the SRE groups get their Azure roles on. */
export interface SRESubscription {
  /** The Azure subscription id. */
  id: string;
  /** `true` for a production subscription. */
  isPrd: boolean;
}

/** Arguments of {@link AzSRERoles}. */
export interface AzSRERolesArgs {
  /** The subscriptions the SRE groups get their Azure roles on, each marked production or not. */
  subscriptions: SRESubscription[];
  /** Turns PIM on for `ROL INFRA AZ-SRE-PROD-OPERATOR` and `ROL INFRA AZ-SRE-PLATFORM-ADMIN`. Needs Entra ID P2. Default `false`. */
  enablePIM?: boolean;
  /** Global approvers (user or group object ids) of PIM activations. */
  approvers?: pulumi.Input<string>[];
  /** Owners of every group this component creates. */
  owners?: pulumi.Input<string>[];
  /** `ROL INFRA AZ-SRE-READER`: its standing members. */
  reader?: { members?: pulumi.Input<string>[] };
  /** `ROL INFRA AZ-SRE-NONPROD-OPERATOR`: its standing members. */
  nonProdOperator?: { members?: pulumi.Input<string>[] };
  /** `ROL INFRA AZ-SRE-PROD-OPERATOR`: eligible members (only with PIM on) and approvers replacing the global ones. */
  prodOperator?: { eligibleMembers?: pulumi.Input<string>[]; approvers?: pulumi.Input<string>[] };
  /** `ROL INFRA AZ-SRE-PLATFORM-ADMIN`: eligible members (only with PIM on) and approvers replacing the global ones. */
  platformAdmin?: { eligibleMembers?: pulumi.Input<string>[]; approvers?: pulumi.Input<string>[] };
}

/** The SRE groups 1, 2, 3, 4 and 8 with their Entra roles, Azure roles per subscription and optional PIM. */
export class AzSRERoles extends BaseComponent<AzSRERolesArgs> {
  public readonly reader!: types.AsOutput<types.GroupRoleOutput>;
  public readonly nonProdOperator!: types.AsOutput<types.GroupRoleOutput>;
  public readonly prodOperator!: types.AsOutput<types.GroupRoleOutput>;
  public readonly platformAdmin!: types.AsOutput<types.GroupRoleOutput>;
  public readonly auditReader!: types.AsOutput<types.GroupRoleOutput>;

  constructor(name: string, args: AzSRERolesArgs, opts?: pulumi.ComponentResourceOptions) {
    super(getComponentResourceType('AzSRERoles'), name, args, opts);
    throw new Error('Not implemented: AzSRERoles');
  }

  public getOutputs() {
    return {
      reader: this.reader,
      nonProdOperator: this.nonProdOperator,
      prodOperator: this.prodOperator,
      platformAdmin: this.platformAdmin,
      auditReader: this.auditReader,
    };
  }
}
