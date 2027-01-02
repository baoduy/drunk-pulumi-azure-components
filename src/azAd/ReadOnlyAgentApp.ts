import * as pulumi from '@pulumi/pulumi';

import { AppRegistrationArgs } from './AppRegistration';
import { BaseComponent } from '../base';

// Acceptance-test stub (DRK-3049): signatures only, the Build sub-task implements them.

/** Microsoft Graph application permissions (name → app role id) the read-only agent app is granted. */
export const READ_ONLY_AGENT_GRAPH_PERMISSIONS: Readonly<Record<string, string>> = Object.freeze({});

export interface ReadOnlyAgentAppArgs extends Pick<
  AppRegistrationArgs,
  'federatedCredentials' | 'enableClientSecret' | 'owners' | 'vaultInfo'
> {
  /** Reader on each, in addition to the stack's subscription. */
  subscriptionIds?: pulumi.Input<string>[];
  /** Log Analytics Data Reader on each workspace resource id. */
  logAnalyticsWorkspaceIds?: pulumi.Input<string>[];
}

/** Throws the error {@link ReadOnlyAgentApp} `name` would throw for `args`. Creates nothing. */
export function assertReadOnlyAgentAppArgs(_name: string, _args: ReadOnlyAgentAppArgs): void {
  throw new Error('Not implemented');
}

export class ReadOnlyAgentApp extends BaseComponent<ReadOnlyAgentAppArgs> {
  public readonly tenantId!: pulumi.Output<string>;
  public readonly clientId!: pulumi.Output<string>;
  public readonly applicationId!: pulumi.Output<string>;
  public readonly servicePrincipalId!: pulumi.Output<string>;

  constructor(name: string, args: ReadOnlyAgentAppArgs = {}, opts?: pulumi.ComponentResourceOptions) {
    super('ReadOnlyAgentApp', name, args, opts);
    throw new Error('Not implemented');
  }

  public getOutputs(): {
    tenantId: pulumi.Output<string>;
    clientId: pulumi.Output<string>;
    applicationId: pulumi.Output<string>;
    servicePrincipalId: pulumi.Output<string>;
  } {
    throw new Error('Not implemented');
  }
}
