import * as azAd from '@pulumi/azuread';
import * as pulumi from '@pulumi/pulumi';

import { AzRole, AzRoleArgs } from './AzRole';
import { RoleAssignment, RoleAssignmentArgs } from './RoleAssignment';
import { AsOutput, GroupRoleOutput, WithMemberOfArgs, WithVaultInfo } from '../types';

import { BaseComponent } from '../base';
import { SecretItemArgs, VaultSecrets } from '../vault';
import { getComponentResourceType } from '../base/helpers';
import { azureEnv, stackInfo } from '../helpers';

export type GroupMembershipClaimsTypes = 'None' | 'SecurityGroup' | 'DirectoryRole' | 'ApplicationGroup' | 'All';

export interface ApplicationAppRole {
  /**
   * Specifies whether this app role definition can be assigned to users and groups by setting to `User`, or to other applications (that are accessing this application in a standalone scenario) by setting to `Application`, or to both.
   */
  allowedMemberTypes: ('User' | 'Application')[];
  /**
   * Description of the app role that appears when the role is being assigned and, if the role functions as an application permissions, during the consent experiences.
   */
  description: pulumi.Input<string>;
  /**
   * Display name for the app role that appears during app role assignment and in consent experiences.
   */
  displayName: pulumi.Input<string>;
  /**
   * Determines if the app role is enabled. Defaults to `true`.
   */
  enabled?: pulumi.Input<boolean>;
  /**
   * The unique identifier of the app role. Must be a valid UUID.
   *
   * > **Tip: Generating a UUID for the `id` field** To generate a value for the `id` field in cases where the actual UUID is not important, you can use the `randomUuid` resource. See the application example in the provider repository.
   */
  id: pulumi.Input<string>;
  /**
   * The value that is used for the `roles` claim in ID tokens and OAuth 2.0 access tokens that are authenticating an assigned service or user principal.
   * Also names the role's `AzRole` group.
   */
  value: string;
  /**
   * Members of the role's `AzRole` group: an enabled role that allows `User` gets a group assigned to it.
   * Use users (or service principals), not groups: Entra ID ignores nested groups in app role assignments.
   */
  members?: NonNullable<AzRoleArgs['members']>;
}

/** A claim name (emitted as a non-essential claim) or the full Entra ID optional-claim definition. */
export type OptionalClaim = pulumi.Input<string> | azAd.types.input.ApplicationOptionalClaimsAccessToken;

/** Trust tokens from an external IdP (GitHub, AKS, ...): an exact `subject`, or a flexible `claimsMatchingExpression`. */
export type FederatedCredential =
  | {
      name: string;
      issuer: pulumi.Input<string>;
      subject: pulumi.Input<string>;
      audiences?: pulumi.Input<pulumi.Input<string>[]>;
    }
  | {
      name: string;
      issuer: pulumi.Input<string>;
      claimsMatchingExpression: pulumi.Input<string>;
      audience?: pulumi.Input<string>;
    };

export interface AppRegistrationArgs
  extends
    WithVaultInfo,
    WithMemberOfArgs,
    Partial<
      Pick<
        azAd.ApplicationArgs,
        | 'identifierUris'
        | 'oauth2PostResponseRequired'
        | 'featureTags'
        | 'api'
        | 'owners'
        | 'requiredResourceAccesses'
        | 'deviceOnlyAuthEnabled'
        | 'fallbackPublicClientEnabled'
        | 'serviceManagementReference'
        | 'templateId'
        /** Defaults to `AzureADMyOrg` (single tenant). */
        | 'signInAudience'
        /** Defaults to `true`. */
        | 'preventDuplicateNames'
        /** Platforms (web, SPA, mobile/desktop); set any combination on one app. */
        | 'web'
        | 'singlePageApplication'
        | 'publicClient'
      >
    > {
  appRoles?: ApplicationAppRole[];
  info?: Partial<
    Pick<
      azAd.ApplicationArgs,
      | 'description'
      | 'displayName'
      | 'logoImage'
      | 'marketingUrl'
      | 'notes'
      | 'privacyStatementUrl'
      | 'supportUrl'
      | 'termsOfServiceUrl'
    >
  >;
  /** Defaults to `SecurityGroup` (`ApplicationGroup` when role assignment is required) when `optionalClaims.enableGroup`. */
  groupMembershipClaims?: pulumi.Input<GroupMembershipClaimsTypes[]>;
  /** Adds `api://<clientId>` as an identifier URI; `identifierUris` cannot reference the app's own client id. */
  enableDefaultIdentifierUri?: boolean;
  /** Client applications pre-authorized for this app's API scopes (no user consent prompt). */
  preAuthorizedApplications?: Array<{
    name: string;
    clientId: pulumi.Input<string>;
    permissionIds: pulumi.Input<pulumi.Input<string>[]>;
  }>;
  federatedCredentials?: FederatedCredential[];
  enableClientSecret?: boolean;
  /** Expiry and rotation trigger of the client secret; changing either replaces the secret. */
  clientSecretOptions?: Pick<azAd.ApplicationPasswordArgs, 'startDate' | 'endDate' | 'rotateWhenChanged'>;
  /** Public certificates the app authenticates with, instead of a client secret. */
  certificates?: Array<{ name: string } & Omit<azAd.ApplicationCertificateArgs, 'applicationId' | 'endDateRelative'>>;
  servicePrincipal?: Partial<
    Pick<
      azAd.ServicePrincipalArgs,
      | 'notificationEmailAddresses'
      | 'preferredSingleSignOnMode'
      | 'samlSingleSignOn'
      | 'accountEnabled'
      | 'alternativeNames'
      | 'description'
      | 'notes'
      | 'loginUrl'
      | 'featureTags'
      | 'useExisting'
    >
  > & {
    /** Defaults to `true`. */
    enable?: boolean;
    /** Always `true` when `appRoles` declares any role. */
    appRoleAssignmentRequired?: pulumi.Input<boolean>;
    /** Groups granted the first app role (or default access when the app declares none). */
    assignedGroupIds?: pulumi.Input<string>[];
    /** Defaults to `true`: no service principal password (nor `principal-secret` vault entry) unless set to `false`. */
    disablePassword?: boolean;
  };
  /** Role assignments to be created for the Service Principal */
  roleAssignments?: Array<Omit<RoleAssignmentArgs, 'roleAssignmentName' | 'principalId' | 'principalType'>>;
  /**Optional Claims*/
  optionalClaims?: {
    enableGroup: boolean;
    accessTokens?: OptionalClaim[];
    idTokens?: OptionalClaim[];
    saml2Tokens?: OptionalClaim[];
  };
}

export class AppRegistration extends BaseComponent<AppRegistrationArgs> {
  public readonly tenantId: pulumi.Output<string>;
  public readonly clientId: pulumi.Output<string>;
  public readonly clientSecret?: pulumi.Output<string>;
  public readonly servicePrincipalId?: pulumi.Output<string>;
  /** The service principal's object id, the principal of grants made to it; not part of `getOutputs()`. */
  public readonly servicePrincipalObjectId?: pulumi.Output<string>;
  public readonly servicePrincipalPassword?: pulumi.Output<string>;
  public readonly applicationId: pulumi.Output<string>;
  /** The `AzRole` group assigned to each app role, keyed by the role's `value`. */
  public readonly roleGroups: Record<string, AsOutput<GroupRoleOutput>> = {};
  private vaultSecrets: ReturnType<VaultSecrets['getOutputs']> = {};

  constructor(name: string, args: AppRegistrationArgs = {}, opts?: pulumi.ComponentResourceOptions) {
    // A caller's deletedWith (e.g. the APIM service) must not reach the Entra app or its vault secrets:
    // neither is deleted with the caller's resource.
    super(getComponentResourceType('AppRegistration'), name, args, opts && { ...opts, deletedWith: undefined });

    //Application
    const { app, clientSecret } = this.createAppRegistration();
    const sp = this.createServicePrincipal(app);

    this.servicePrincipalId = sp?.servicePrincipalId;
    this.servicePrincipalObjectId = sp?.servicePrincipalObjectId;
    this.servicePrincipalPassword = sp?.servicePrincipalPassword;
    this.clientId = app.clientId;
    this.clientSecret = clientSecret;
    this.tenantId = azureEnv.tenantId;
    this.applicationId = app.id;

    const ss: { [key: string]: SecretItemArgs } = {
      'client-id': { value: app.clientId, contentType: `AppRegistration:${this.name}` },
    };
    if (clientSecret) {
      ss['client-secret'] = { value: clientSecret, contentType: `AppRegistration:${this.name}` };
    }
    if (sp?.servicePrincipalId) {
      ss['principal-id'] = { value: sp.servicePrincipalId, contentType: `AppRegistration:${this.name}` };
    }
    if (sp?.servicePrincipalPassword) {
      ss['principal-secret'] = { value: sp.servicePrincipalPassword, contentType: `AppRegistration:${this.name}` };
    }

    this.addSecrets(ss);
    this.registerOutputs();
  }

  public getOutputs() {
    return {
      tenantId: this.tenantId,
      clientId: this.clientId,
      servicePrincipalId: this.servicePrincipalId,
      vaultSecrets: this.vaultSecrets,
      applicationId: this.applicationId,
      roleGroups: this.roleGroups,
    };
  }

  /** Declaring roles means only assigned principals may sign in. */
  private get appRoleAssignmentRequired() {
    return this.args.appRoles?.length ? true : this.args.servicePrincipal?.appRoleAssignmentRequired;
  }

  private createOptionalClaims() {
    const { optionalClaims } = this.args;
    const toClaim = (c: OptionalClaim): azAd.types.input.ApplicationOptionalClaimsAccessToken =>
      typeof c === 'object' && 'name' in c && !pulumi.Output.isInstance(c)
        ? c
        : { additionalProperties: [], essential: false, name: c as pulumi.Input<string> };
    const results = {
      accessTokens: optionalClaims?.accessTokens?.map(toClaim) ?? [],
      idTokens: optionalClaims?.idTokens?.map(toClaim) ?? [],
      saml2Tokens: optionalClaims?.saml2Tokens?.map(toClaim) ?? [],
    };

    if (optionalClaims?.enableGroup) {
      results.accessTokens.push({
        additionalProperties: [],
        essential: false,
        name: 'groups',
      });
      results.idTokens.push({
        additionalProperties: [],
        essential: false,
        name: 'groups',
      });
      results.saml2Tokens.push({
        additionalProperties: [],
        essential: false,
        name: 'groups',
      });
    }

    return results;
  }
  private createAppRegistration() {
    const {
      info,
      enableClientSecret,
      clientSecretOptions,
      certificates,
      federatedCredentials,
      preAuthorizedApplications,
      enableDefaultIdentifierUri,
      optionalClaims,
      servicePrincipal,
      appRoles,
      ...props
    } = this.args;

    const optionalClaimsFinal = this.createOptionalClaims();

    const app = new azAd.Application(
      `${stackInfo.stack}-${this.name}`,
      {
        ...props,
        ...info,
        appRoles: appRoles?.map(({ members, ...role }) => role),

        displayName: info?.displayName ?? `${stackInfo.stack}-${this.name}`,
        description: info?.description ?? `${stackInfo.stack}-${this.name}`,
        preventDuplicateNames: props.preventDuplicateNames ?? true,
        signInAudience: props.signInAudience ?? 'AzureADMyOrg',
        groupMembershipClaims:
          props.groupMembershipClaims ??
          (optionalClaims?.enableGroup
            ? [this.appRoleAssignmentRequired ? 'ApplicationGroup' : 'SecurityGroup']
            : undefined),
        optionalClaims: optionalClaimsFinal,
      },
      { ...this.opts, parent: this, ignoreChanges: ['tags', 'identifierUris'] },
    );

    const clientSecret = enableClientSecret
      ? new azAd.ApplicationPassword(
          `${this.name}-client-secret`,
          {
            ...clientSecretOptions,
            displayName: this.name,
            applicationId: app.id,
          },
          { dependsOn: app, parent: this },
        )
      : undefined;

    // Children go with the app: a credential removed from code must stop being trusted in Entra ID.
    const childOpts = { dependsOn: app, deletedWith: app, parent: this };

    certificates?.forEach(
      ({ name, ...cert }) =>
        new azAd.ApplicationCertificate(`${this.name}-cert-${name}`, { ...cert, applicationId: app.id }, childOpts),
    );

    federatedCredentials?.forEach((f) => {
      const common = { applicationId: app.id, displayName: f.name, description: f.name, issuer: f.issuer };
      const name = `${this.name}-federated-${f.name}`;
      if ('claimsMatchingExpression' in f)
        return new azAd.ApplicationFlexibleFederatedIdentityCredential(
          name,
          {
            ...common,
            claimsMatchingExpression: f.claimsMatchingExpression,
            audience: f.audience ?? 'api://AzureADTokenExchange',
          },
          childOpts,
        );
      return new azAd.ApplicationFederatedIdentityCredential(
        name,
        { ...common, subject: f.subject, audiences: f.audiences ?? ['api://AzureADTokenExchange'] },
        childOpts,
      );
    });

    if (enableDefaultIdentifierUri)
      new azAd.ApplicationIdentifierUri(
        `${this.name}-identifier-uri`,
        { applicationId: app.id, identifierUri: pulumi.interpolate`api://${app.clientId}` },
        childOpts,
      );

    preAuthorizedApplications?.forEach(
      (p) =>
        new azAd.ApplicationPreAuthorized(
          `${this.name}-preauth-${p.name}`,
          { applicationId: app.id, authorizedClientId: p.clientId, permissionIds: p.permissionIds },
          childOpts,
        ),
    );

    return { app, clientSecret: clientSecret?.value };
  }

  private createServicePrincipal(app: azAd.Application) {
    const { servicePrincipal = {}, appRoles } = this.args;
    if (servicePrincipal.enable === false) {
      // The service principal is the grantee: without it the grants would be dropped silently.
      if (this.args.roleAssignments?.length)
        throw new Error(`AppRegistration '${this.name}' sets roleAssignments but servicePrincipal.enable is false.`);
      return undefined;
    }
    const { enable, assignedGroupIds, disablePassword = true, ...spProps } = servicePrincipal;

    //Service Principal
    const sp = new azAd.ServicePrincipal(
      `${this.name}-sp`,
      {
        ...spProps,
        description: spProps.description ?? this.name,
        appRoleAssignmentRequired: this.appRoleAssignmentRequired,
        clientId: app.clientId,
        owners: this.args.owners,
      },
      { dependsOn: app, deletedWith: app, parent: this },
    );

    const spPass = disablePassword
      ? undefined
      : new azAd.ServicePrincipalPassword(
          `${this.name}-sp-pass`,
          {
            displayName: this.name,
            servicePrincipalId: pulumi.interpolate`/servicePrincipals/${sp.objectId}`,
          },
          { dependsOn: sp, deletedWith: sp, parent: this },
        );

    // Assignments go with the service principal: one removed from code must stop granting access.
    const assignmentOpts = { dependsOn: sp, deletedWith: sp, parent: this };

    if (assignedGroupIds) {
      // The all-zero id is Entra ID's "default access" role, valid only when the app declares no roles.
      const appRoleId = appRoles?.[0]?.id ?? '00000000-0000-0000-0000-000000000000';
      pulumi.output(assignedGroupIds).apply((ids) =>
        ids.map(
          (id) =>
            new azAd.AppRoleAssignment(
              `${this.name}-sp-appRole-${id}`,
              {
                appRoleId,
                resourceObjectId: sp.objectId,
                principalObjectId: id,
              },
              assignmentOpts,
            ),
        ),
      );
    }

    // Groups can only hold roles that allow `User`, and Entra ID refuses assignments to a disabled role.
    appRoles
      ?.filter((role) => role.allowedMemberTypes.includes('User') && role.enabled !== false)
      .forEach((role) => {
        // The group outlives the service principal: Entra ID does not delete groups with it.
        const group = new AzRole(`${this.name}-${role.value}`, { members: role.members }, { parent: this });
        this.roleGroups[role.value] = group.getOutputs();
        new azAd.AppRoleAssignment(
          `${this.name}-sp-role-${role.value}`,
          { appRoleId: role.id, resourceObjectId: sp.objectId, principalObjectId: group.group.objectId },
          { ...assignmentOpts, dependsOn: [sp, group] },
        );
      });

    this.addRoleAssignments(sp);
    this.addMemberOf(sp);

    return {
      servicePrincipalId: sp.id,
      servicePrincipalObjectId: sp.objectId,
      servicePrincipalPassword: spPass?.value,
    };
  }

  private addRoleAssignments(sv: azAd.ServicePrincipal) {
    const { roleAssignments } = this.args;
    if (!roleAssignments) return;

    const seen: Record<string, number> = {};
    return roleAssignments.map((role) => {
      const n = (seen[role.roleName] = (seen[role.roleName] ?? 0) + 1);
      // The first of each role keeps its original name, so existing assignments are not recreated.
      const name = n === 1 ? `${this.name}-${role.roleName}` : `${this.name}-${role.roleName}-${n}`;
      return new RoleAssignment(
        name,
        { ...role, principalId: sv.objectId, principalType: 'ServicePrincipal' },
        { dependsOn: sv, parent: this },
      );
    });
  }

  private addMemberOf(sv: azAd.ServicePrincipal) {
    if (!this.args.memberof) return;
    this.args.memberof.forEach((group) =>
      pulumi.output(group).apply(
        (id) =>
          new azAd.GroupMember(
            `${this.name}-${id.objectId}`,
            {
              groupObjectId: id.objectId,
              memberObjectId: sv.objectId,
            },
            { dependsOn: sv, deletedWith: sv, parent: this },
          ),
      ),
    );
  }

  private addSecrets(secrets: { [key: string]: SecretItemArgs }) {
    if (!this.args.vaultInfo) return;

    const secret = new VaultSecrets(
      this.name,
      {
        vaultInfo: this.args.vaultInfo,
        secrets,
      },
      { ...this.childOpts, parent: this },
    );
    this.vaultSecrets = secret.getOutputs();
    return secret;
  }
}
