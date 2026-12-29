import * as pulumi from '@pulumi/pulumi';
import * as vnet from '../vnet';

import { BaseResourceComponent, CommonBaseArgs } from '../base';
import * as types from '../types';

export interface ManagedRedisArgs extends CommonBaseArgs {
  /** Defaults to `Balanced_B0`. */
  sku?: { name: pulumi.Input<string> };
  /** Unset: enabled in prd, disabled elsewhere. */
  highAvailability?: boolean;
  /** Defaults to `EnterpriseCluster`. Cannot be changed once the database exists. */
  clusteringPolicy?: 'EnterpriseCluster' | 'OSSCluster';
  /** Access keys are off (Entra ID only) unless this is `true`. */
  enableAccessKeyAuthentication?: boolean;
  additionalUserAssignedIds?: Array<{
    name: string;
    /** The principal object ID of the identity, not its client ID. */
    principalId: pulumi.Input<string>;
  }>;
  network?: Pick<types.NetworkArgs, 'privateLink' | 'publicNetworkAccess'>;
}

export class ManagedRedis extends BaseResourceComponent<ManagedRedisArgs> {
  public readonly id!: pulumi.Output<string>;
  public readonly resourceName!: pulumi.Output<string>;
  public privateLink: ReturnType<vnet.PrivateEndpoint['getOutputs']> | undefined;
  /** `password` is the database access key; absent when access-key auth is disabled. */
  public readonly credentials!: { host: pulumi.Output<string>; port: string; password?: pulumi.Output<string> };

  constructor(name: string, args: ManagedRedisArgs, opts?: pulumi.ComponentResourceOptions) {
    super('ManagedRedis', name, args, opts);
    this.registerOutputs();
    // Acceptance-test stub (DRK-2785): the Build sub-task replaces this constructor body.
    throw new Error('ManagedRedis is not implemented');
  }

  public getOutputs(): types.ResourceOutputs & {
    privateLink?: ReturnType<vnet.PrivateEndpoint['getOutputs']>;
    credentials: ManagedRedis['credentials'];
  } {
    return {
      id: this.id,
      resourceName: this.resourceName,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
      privateLink: this.privateLink,
      credentials: this.credentials,
    };
  }
}
