import * as pulumi from '@pulumi/pulumi';

import { AppRegistration, AppRegistrationArgs } from './AppRegistration';
import { BaseComponent } from '../base';
import { azureEnv } from '../helpers';

const GRAPH_APP_ID = '00000003-0000-0000-c000-000000000000';

/** Microsoft Graph application permissions (name → app role id) the Azure deployment option declares. */
export const AZURE_DEPLOYER_GRAPH_PERMISSIONS: Readonly<Record<string, string>> = {
  'Application.ReadWrite.All': '1bfefb4e-e0b5-418b-a88f-73c46d2cc8e9',
  'Group.ReadWrite.All': '62a82d76-70ea-41e2-9197-370581804d09',
  'GroupMember.ReadWrite.All': 'dbaae8cf-10b5-4b86-a4a1-f871c94c6695',
  'AppRoleAssignment.ReadWrite.All': '06b708a9-e830-4db3-a914-8e69da51d44f',
  'Directory.Read.All': '7ab1d382-f21e-4acd-a863-ba3e13f7da61',
  'RoleManagement.ReadWrite.Directory': '9e3f62cf-ca93-4989-b6ce-bf83c28f9fe8',
  'RoleManagementPolicy.ReadWrite.AzureADGroup': 'b38dcc4d-a239-4ed6-aa84-6c65b284f97c',
  'PrivilegedEligibilitySchedule.ReadWrite.AzureADGroup': '618b6020-bca8-4de6-99f6-ef445fa4d857',
};

/** Microsoft Graph application permissions (name → app role id) the Entra deployment option declares. */
// AT stub (DRK-2907): signature only; the Build gives it the 8 Entra permissions.
export declare const ENTRA_DEPLOYER_GRAPH_PERMISSIONS: Readonly<Record<string, string>>;

/** Microsoft Graph application permissions (name → app role id) the Intune deployment option declares. */
export const INTUNE_DEPLOYER_GRAPH_PERMISSIONS: Readonly<Record<string, string>> = {
  'DeviceManagementConfiguration.ReadWrite.All': '9241abd9-d0e6-425a-bd4f-47ba86e767a4',
  'DeviceManagementServiceConfig.ReadWrite.All': '5ac13192-7ace-4fcf-b828-1a26f28068ee',
  'DeviceManagementManagedDevices.ReadWrite.All': '243333ab-4d21-40cb-a475-36241daa0842',
  'DeviceManagementRBAC.ReadWrite.All': 'e330c4f0-4170-414e-a55a-2f022ec2b57b',
};

/**
 * Arguments of {@link InfraPulumiDeployer}. At least one deployment option must be on.
 *
 * `federatedCredentials` let a pipeline sign in with no stored secret; protect who can change them
 * (break-glass owners only), as they grant everything this identity holds.
 */
export interface InfraPulumiDeployerArgs extends Pick<
  AppRegistrationArgs,
  'federatedCredentials' | 'enableClientSecret' | 'clientSecretOptions' | 'owners' | 'info' | 'vaultInfo'
> {
  /** Grants `Owner` on the subscriptions and the Graph permissions Azure components need. Defaults to `true`. */
  enableAzureDeployment?: boolean;
  /** Declares the 8 Entra Graph permissions. Defaults to the resolved `enableAzureDeployment`. */
  enableEntraDeployment?: boolean;
  /**
   * Grants the Graph permissions Intune components need. Defaults to `false`.
   * The MDM roles and Infra roles components need this option as well as the Azure one.
   */
  enableIntuneDeployment?: boolean;
  /** Extra subscriptions granted `Owner`, after the stack's own. Ignored when the Azure option is off. */
  subscriptionIds?: pulumi.Input<string>[];
}

/**
 * Throws the error {@link InfraPulumiDeployer} `name` would throw for `args`: both deployment options off.
 * Creates nothing.
 */
export function assertInfraPulumiDeployerArgs(name: string, args: InfraPulumiDeployerArgs): void {
  const { enableAzureDeployment = true, enableIntuneDeployment = false } = args;
  if (!enableAzureDeployment && !enableIntuneDeployment)
    throw new Error(
      `InfraPulumiDeployer '${name}': enableAzureDeployment and enableIntuneDeployment are both off; turn on at least one.`,
    );
}

/**
 * The Entra ID identity a pipeline signs in as to run Pulumi deployments.
 *
 * The Graph permissions are only declared: a Global Administrator must grant admin consent after the first deploy
 * and again whenever the permissions change. The deployer never grants consent itself.
 * The MDM roles and Infra roles components need `enableIntuneDeployment` as well as `enableAzureDeployment`.
 */
export class InfraPulumiDeployer extends BaseComponent<InfraPulumiDeployerArgs> {
  public readonly tenantId: pulumi.Output<string>;
  public readonly clientId: pulumi.Output<string>;
  public readonly applicationId: pulumi.Output<string>;
  public readonly servicePrincipalId: pulumi.Output<string>;
  private readonly vaultSecrets: ReturnType<AppRegistration['getOutputs']>['vaultSecrets'];

  constructor(name: string, args: InfraPulumiDeployerArgs = {}, opts?: pulumi.ComponentResourceOptions) {
    super('InfraPulumiDeployer', name, args, opts);

    const { enableAzureDeployment = true, enableIntuneDeployment = false, subscriptionIds = [], ...appArgs } = args;
    // refused before the first child resource registers
    assertInfraPulumiDeployerArgs(name, args);

    const permissions = {
      ...(enableAzureDeployment ? AZURE_DEPLOYER_GRAPH_PERMISSIONS : {}),
      ...(enableIntuneDeployment ? INTUNE_DEPLOYER_GRAPH_PERMISSIONS : {}),
    };

    const app = new AppRegistration(
      name,
      {
        ...appArgs,
        requiredResourceAccesses: [
          {
            resourceAppId: GRAPH_APP_ID,
            resourceAccesses: Object.values(permissions).map((id) => ({ id, type: 'Role' })),
          },
        ],
        // The stack's subscription comes first so it keeps the unsuffixed assignment name.
        roleAssignments: enableAzureDeployment
          ? [azureEnv.defaultSubScope, ...subscriptionIds.map((id) => pulumi.interpolate`/subscriptions/${id}`)].map(
              (scope) => ({ roleName: 'Owner', scope }),
            )
          : undefined,
      },
      { parent: this },
    );

    const outputs = app.getOutputs();
    this.tenantId = outputs.tenantId;
    this.clientId = outputs.clientId;
    this.applicationId = outputs.applicationId;
    // The service principal is always enabled here, so its id is always set.
    this.servicePrincipalId = outputs.servicePrincipalId!;
    this.vaultSecrets = outputs.vaultSecrets;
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
