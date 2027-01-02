import * as azAd from '@pulumi/azuread';
import * as pulumi from '@pulumi/pulumi';

import { AppRegistration, AppRegistrationArgs } from './AppRegistration';
import { BaseComponent } from '../base';
import { azureEnv } from '../helpers';
import { VaultSecrets } from '../vault';

const GRAPH_APP_ID = '00000003-0000-0000-c000-000000000000';

/** Microsoft Graph application permissions (name → app role id) the read-only agent app is granted. */
export const READ_ONLY_AGENT_GRAPH_PERMISSIONS: Readonly<Record<string, string>> = Object.freeze({
  'Directory.Read.All': '7ab1d382-f21e-4acd-a863-ba3e13f7da61',
  'Policy.Read.All': '246dd0d5-5bd0-4def-940b-0421030a5b68',
  'AuditLog.Read.All': 'b0afded3-3588-46d8-8b3d-9842eff778da',
  'RoleManagement.Read.Directory': '483bed4a-2ad3-4361-a73b-c83ccdbdc53c',
  'IdentityRiskyUser.Read.All': 'dc5007c0-2d7d-4c42-879c-2dab87571379',
  'IdentityRiskEvent.Read.All': '6e472fd1-ad78-48da-a0f0-97ab2c6b769e',
  'DeviceManagementManagedDevices.Read.All': '2f51be20-0bb4-4fed-bf7b-db946066c75e',
  'DeviceManagementConfiguration.Read.All': 'dc377aa6-52d8-4e23-b271-2a7ae04cedf3',
  'DeviceManagementApps.Read.All': '7a6ee1e7-141e-4cec-ae74-d9db155731ff',
  'DeviceManagementServiceConfig.Read.All': '06a5fe6d-c49d-46a7-b082-56b1b14103c7',
  'DeviceManagementRBAC.Read.All': '58ca0d9a-1575-47e1-a3cb-007ef2e4583b',
});

/**
 * Arguments of {@link ReadOnlyAgentApp}: nothing here can add a permission. `enableClientSecret` defaults to `false`;
 * sign in with `federatedCredentials` and protect who can change them with `owners`.
 */
export interface ReadOnlyAgentAppArgs extends Pick<
  AppRegistrationArgs,
  'federatedCredentials' | 'enableClientSecret' | 'owners' | 'vaultInfo'
> {
  /** Reader on each, in addition to the stack's subscription. */
  subscriptionIds?: pulumi.Input<string>[];
  /** Log Analytics Data Reader on each workspace resource id. */
  logAnalyticsWorkspaceIds?: pulumi.Input<string>[];
}

const ALLOWED_OPTIONS: ReadonlyArray<string> = [
  'federatedCredentials',
  'enableClientSecret',
  'owners',
  'vaultInfo',
  'subscriptionIds',
  'logAnalyticsWorkspaceIds',
] satisfies Array<keyof ReadOnlyAgentAppArgs>;

/**
 * Throws the error {@link ReadOnlyAgentApp} `name` would throw for `args`: any option outside
 * {@link ReadOnlyAgentAppArgs}, even one a cast let through. Creates nothing.
 */
export function assertReadOnlyAgentAppArgs(name: string, args: ReadOnlyAgentAppArgs): void {
  const key = Object.keys(args).find((k) => !ALLOWED_OPTIONS.includes(k));
  if (key) throw new Error(`ReadOnlyAgentApp '${name}': option '${key}' is not allowed; the permission set is fixed.`);
}

/**
 * A read-only Entra ID app for a monitoring agent. It is granted, in the deployment and with no admin consent step,
 * exactly the Graph permissions in {@link READ_ONLY_AGENT_GRAPH_PERMISSIONS}, `Reader` on the stack's subscription and
 * on `subscriptionIds`, and `Log Analytics Data Reader` on `logAnalyticsWorkspaceIds`; nothing else.
 * Granting needs the deployer's `AppRoleAssignment.ReadWrite.All`. Microsoft Graph's service principal is only read.
 */
export class ReadOnlyAgentApp extends BaseComponent<ReadOnlyAgentAppArgs> {
  public readonly tenantId: pulumi.Output<string>;
  public readonly clientId: pulumi.Output<string>;
  public readonly applicationId: pulumi.Output<string>;
  public readonly servicePrincipalId: pulumi.Output<string>;
  /** Where the tenant id and application id are saved; not part of `getOutputs()`. */
  private readonly vaultSecrets?: ReturnType<VaultSecrets['getOutputs']>;

  constructor(name: string, args: ReadOnlyAgentAppArgs = {}, opts?: pulumi.ComponentResourceOptions) {
    super('ReadOnlyAgentApp', name, args, opts);
    // refused before the first child resource registers
    assertReadOnlyAgentAppArgs(name, args);

    const { subscriptionIds = [], logAnalyticsWorkspaceIds = [], ...appArgs } = args;
    const permissions = Object.entries(READ_ONLY_AGENT_GRAPH_PERMISSIONS);

    // The stack's subscription comes first so it keeps the unsuffixed assignment name.
    const roleAssignments = [
      ...[azureEnv.defaultSubScope, ...subscriptionIds.map((id) => pulumi.interpolate`/subscriptions/${id}`)].map(
        (scope) => ({ roleName: 'Reader', scope }),
      ),
      ...logAnalyticsWorkspaceIds.map((scope) => ({ roleName: 'Log Analytics Data Reader', scope })),
    ];

    const app = new AppRegistration(
      name,
      {
        ...appArgs,
        requiredResourceAccesses: [
          { resourceAppId: GRAPH_APP_ID, resourceAccesses: permissions.map(([, id]) => ({ id, type: 'Role' })) },
        ],
        roleAssignments,
      },
      { parent: this },
    );

    // A data source, never a managed resource: destroying the stack must not delete Graph's service principal.
    const graph = azAd.getServicePrincipalOutput({ clientId: GRAPH_APP_ID }, { parent: this });
    // The service principal is always enabled here, so its ids are always set.
    const principalObjectId = app.servicePrincipalObjectId!;
    permissions.forEach(
      ([permission, appRoleId]) =>
        new azAd.AppRoleAssignment(
          `${name}-graph-${permission}`,
          { appRoleId, principalObjectId, resourceObjectId: graph.objectId },
          { parent: this, deletedWith: app },
        ),
    );

    const outputs = app.getOutputs();
    this.tenantId = outputs.tenantId;
    this.clientId = outputs.clientId;
    this.applicationId = outputs.applicationId;
    this.servicePrincipalId = outputs.servicePrincipalId!;

    // AppRegistration saves the client id and principal id; the other two ids go beside them.
    if (args.vaultInfo) {
      const secrets = new VaultSecrets(
        name,
        {
          vaultInfo: args.vaultInfo,
          secrets: {
            'tenant-id': { value: this.tenantId, contentType: `ReadOnlyAgentApp:${name}` },
            'application-id': { value: this.applicationId, contentType: `ReadOnlyAgentApp:${name}` },
          },
        },
        { parent: this },
      );
      this.vaultSecrets = secrets.getOutputs();
    }

    this.registerOutputs();
  }

  public getOutputs() {
    return {
      tenantId: this.tenantId,
      clientId: this.clientId,
      applicationId: this.applicationId,
      servicePrincipalId: this.servicePrincipalId,
    };
  }
}
