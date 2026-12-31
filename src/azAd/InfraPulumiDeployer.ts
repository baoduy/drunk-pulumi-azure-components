import * as pulumi from '@pulumi/pulumi';

import { AppRegistration, AppRegistrationArgs } from './AppRegistration';
import { BaseComponent } from '../base';

// Acceptance-test stub (DRK-2856): signatures only; the Build sub-task implements them.
function notImplemented<T>(): T {
  throw new Error('InfraPulumiDeployer is not implemented yet.');
}

/** Microsoft Graph application permissions (name → app role id) the Azure deployment option declares. */
export const AZURE_DEPLOYER_GRAPH_PERMISSIONS: Readonly<Record<string, string>> = {};

/** Microsoft Graph application permissions (name → app role id) the Intune deployment option declares. */
export const INTUNE_DEPLOYER_GRAPH_PERMISSIONS: Readonly<Record<string, string>> = {};

export interface InfraPulumiDeployerArgs extends Pick<
  AppRegistrationArgs,
  'federatedCredentials' | 'enableClientSecret' | 'clientSecretOptions' | 'owners' | 'info' | 'vaultInfo'
> {
  /** Defaults to `true`. */
  enableAzureDeployment?: boolean;
  /** Defaults to `false`. */
  enableIntuneDeployment?: boolean;
  subscriptionIds?: pulumi.Input<string>[];
}

/** The Entra ID identity a pipeline signs in as to run Pulumi deployments. */
export class InfraPulumiDeployer extends BaseComponent<InfraPulumiDeployerArgs> {
  public readonly tenantId: pulumi.Output<string>;
  public readonly clientId: pulumi.Output<string>;
  public readonly applicationId: pulumi.Output<string>;
  public readonly servicePrincipalId: pulumi.Output<string>;
  private readonly vaultSecrets: ReturnType<AppRegistration['getOutputs']>['vaultSecrets'];

  constructor(name: string, args: InfraPulumiDeployerArgs = {}, opts?: pulumi.ComponentResourceOptions) {
    super('InfraPulumiDeployer', name, args, opts);
    this.tenantId = notImplemented();
    this.clientId = notImplemented();
    this.applicationId = notImplemented();
    this.servicePrincipalId = notImplemented();
    this.vaultSecrets = notImplemented();
    this.registerOutputs();
  }

  public getOutputs() {
    return {
      tenantId: this.tenantId,
      clientId: this.clientId,
      applicationId: this.applicationId,
      servicePrincipalId: this.servicePrincipalId,
      vaultSecrets: this.vaultSecrets,
    };
  }
}
