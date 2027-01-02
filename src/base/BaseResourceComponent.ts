import * as azAd from '@pulumi/azuread';
import * as pulumi from '@pulumi/pulumi';
import * as types from '../types';

import { RandomPassword, RandomPasswordArgs } from '../common/RandomPassword';
import { RandomString, RandomStringArgs } from '../common/RandomString';
import { VaultSecrets } from '../vault/VaultSecrets';
import { addVaultGroupMember } from '../vault/helpers';

import { BaseComponent } from './BaseComponent';
import { EncryptionKey } from '../vault/EncryptionKey';
import { RoleAssignment } from '../azAd/RoleAssignment';
import { SecretItemArgs } from '../vault/VaultSecret';
import { getComponentResourceType } from './helpers';
import * as authorization from '@pulumi/azure-native/authorization';
import * as monitor from '@pulumi/azure-native/monitor';

/**
 * Base interface for resource component arguments that combines vault information
 * and Azure AD group role requirements.
 *
 * This interface extends:
 * - WithVaultInfo: Provides Azure Key Vault configuration
 * - WithGroupRolesArgs: Defines Azure AD group role assignments
 */
export interface BaseArgs extends types.WithVaultInfo, types.WithGroupRolesArgs {}

/**
 * Extended interface that includes resource group input parameters
 * alongside base vault and role requirements
 */
export interface CommonBaseArgs
  extends BaseArgs, types.WithResourceGroupInputs, types.WithResourceIdentityFlag, types.WithUserAssignedIdentity {}

/**
 * BaseResourceComponent serves as a foundational abstract class for Azure resource management
 * with integrated Key Vault capabilities. It provides:
 *
 * Key Features:
 * - Automated secret management with Azure Key Vault integration
 * - Resource group handling and organization
 * - Managed identity role assignments
 * - Resource locking capabilities
 * - Random string/password generation
 * - Encryption key management
 *
 * This component is designed to be extended by specific Azure resource implementations
 * that require secure secret management and standardized resource organization.
 *
 * @template TArgs - Type parameter extending BaseArgs to define required component arguments
 */
export abstract class BaseResourceComponent<TArgs extends BaseArgs> extends BaseComponent<TArgs> {
  public vaultSecrets?: pulumi.Output<string>[];
  private _secrets: { [key: string]: pulumi.Input<string> } = {};
  private _vaultSecretsCreated: boolean = false;
  private _outputsRegistered: boolean = false;

  /**
   * Creates a new instance of BaseResourceComponent
   * @param type - The type of the resource component
   * @param name - The unique name of the resource component
   * @param args - Arguments containing vault and resource group information
   * @param opts - Optional component resource options
   */
  protected constructor(
    private readonly type: string,
    public readonly name: string,
    protected readonly args: TArgs,
    protected readonly opts?: pulumi.ComponentResourceOptions,
  ) {
    super(getComponentResourceType(type), name, args, opts);
  }

  /**
   * Adds a managed identity to a specified Azure AD group role
   * @param roleType - The type of group role to add the identity to (from GroupRoleTypes enum)
   * @param memberId - A User ObjectId, Group ObjectID or principal ID
   * @returns A new GroupMember resource if successful, undefined if groupRoles not configured or identity invalid
   */
  public addMemberToGroupRole(roleType: types.GroupRoleTypes, memberId: pulumi.Input<string | undefined> | undefined) {
    const { groupRoles } = this.args;
    if (!groupRoles) return;

    return pulumi.output(memberId).apply((i) => {
      if (!i) return;
      return new azAd.GroupMember(
        `${this.name}-${roleType}-${i}`,
        {
          groupObjectId: groupRoles[roleType].objectId,
          memberObjectId: i,
        },
        { parent: this, retainOnDelete: true },
      );
    });
  }

  /**
   * Adds an identity to the `vaultInfo` Key Vault's own group, which is how a component gets access to the vault.
   * The vault's roles are no longer granted at resource-group level, so `addMemberToGroupRole` alone gives no vault access.
   */
  public addMemberToVaultRole(roleType: types.GroupRoleTypes, memberId: pulumi.Input<string | undefined> | undefined) {
    return addVaultGroupMember(this.name, this.args.vaultInfo, roleType, memberId, this);
  }

  public getOutputs(): pulumi.Inputs | pulumi.Output<pulumi.Inputs> {
    return { vaultSecrets: this.vaultSecrets };
  }

  /** Assigns a role to a principal at the scope of this resource.
   * @param roleName The name of the role to assign (e.g., "Contributor", "Reader").
   * @param principalType The type of the principal (e.g., "User", "Group", "ServicePrincipal").
   * @param principalId The ID of the principal to whom the role is assigned.
   * @param scope
   * @returns A RoleAssignment resource representing the role assignment.
   * */
  public roleAssignment({
    roleName,
    principalType,
    principalId,
    scope,
  }: {
    roleName: pulumi.Input<string>;
    principalId: pulumi.Input<string>;
    principalType: types.PrincipalTypes;
    /**if this scope is not provided then it will grant the permission to this resources*/
    scope?: pulumi.Input<string>;
  }) {
    if (!scope) {
      scope = this.getOutputs()?.id;
    }
    if (!scope) {
      throw new Error(`Resource ID is not available for role assignment in component "${this.type}:${this.name}"`);
    }

    return pulumi.output([roleName, principalId, scope]).apply(([role, id, s]) => {
      const n = this.getNameOrHash(`${this.name}-${role}-${id}-${s}`);
      return new RoleAssignment(
        n,
        {
          // pass the original inputs, not the resolved strings: they carry the dependency that deletes this first
          principalId,
          principalType,
          roleName: role,
          scope,
        },
        { parent: this },
      );
    });
  }

  public grantPermissionsToIdentity({ identity, resource, roleNames }: types.GrantIdentityRoles) {
    return pulumi.output(identity).apply((id) => {
      if (!id?.principalId) return;

      return pulumi.output(resource).apply((re) =>
        roleNames.map((r) =>
          pulumi.interpolate`${this.name}-${re!.resourceName}-${r}`.apply(
            (n) =>
              new RoleAssignment(
                n,
                {
                  principalId: id!.principalId,
                  principalType: 'ServicePrincipal',
                  roleName: r,
                  scope: re.id,
                },
                { parent: this, retainOnDelete: true },
              ),
          ),
        ),
      );
    });
  }

  /**
   * Adds a single secret to the component
   * Can be called multiple times to add different secrets
   * @param name - The name of the secret
   * @param value - The value to be stored in the secret
   * @throws Error when called after registerOutputs(), as the secret would never reach the vault
   */
  protected addSecret(name: string, value: pulumi.Input<string>) {
    this.ensureSecretsOpen([name]);
    this._secrets[name] = value;
  }

  /**
   * Adds multiple secrets to the component at once
   * The given secrets merge into the existing set; a key already present is overwritten
   * May be called more than once, but every call must come before registerOutputs()
   * @param secrets - Object containing secret name-value pairs
   * @throws Error when called after registerOutputs(), as the secrets would never reach the vault
   */
  protected addSecrets(secrets: { [key: string]: pulumi.Input<string> }) {
    this.ensureSecretsOpen(Object.keys(secrets));
    this._secrets = { ...this._secrets, ...secrets };
  }

  /**
   * Overwrote this method with no parameters as it will be provided by calling getOutputs method.
   */
  protected registerOutputs(): void {
    this.postCreated();
    this._outputsRegistered = true;
    super.registerOutputs();
  }

  /**
   * Sends the given resource logs of `resourceUri` to the caller's Log Analytics workspace and/or storage account.
   * Each log and metric is enabled by category name. The caller's `logCategories` / `metricCategories` replace the defaults.
   * @param name - The Pulumi resource name of the diagnostic setting
   * @param resourceUri - The id of the resource whose logs are sent
   * @param categories - The default log categories to send
   * @param dest - The destinations and category overrides; a missing `id` means that destination is not used
   * @param metrics - The default metric categories to send, e.g. `AllMetrics`
   * @returns The diagnostic setting, or undefined when neither destination is given
   */
  protected createDiagnosticSetting(
    name: string,
    resourceUri: pulumi.Input<string>,
    categories: string[],
    { logWorkspace, logStorage, logCategories, metricCategories }: types.WithDiagnosticLogs,
    metrics: string[] = [],
  ) {
    if (!logWorkspace?.id && !logStorage?.id) return undefined;
    const logs = logCategories ?? categories;
    const metricList = metricCategories ?? metrics;

    return new monitor.DiagnosticSetting(
      name,
      {
        name: 'drunk-diag',
        resourceUri,
        workspaceId: logWorkspace?.id,
        storageAccountId: logStorage?.id,
        logs: logs.map((category) => ({ category, enabled: true })),
        metrics: metricList.length ? metricList.map((category) => ({ category, enabled: true })) : undefined,
      },
      { parent: this },
    );
  }

  /**
   * Creates a new encryption key in the Azure Key Vault
   * @returns A new EncryptionKey instance if vaultInfo is provided, undefined otherwise
   */
  protected getEncryptionKey({ name, keySize }: { name?: string; keySize?: 2048 | 3072 | 4096 } = {}) {
    const vault = this.args.vaultInfo;
    if (!vault) {
      throw new Error(`The VaultInfo is required for encryption key creation in component "${this.type}:${this.name}"`);
    }

    return new EncryptionKey(
      name ? `${this.name}-${name}` : this.name,
      // No argument at all keeps the 4096 default; a named key with no size leaves it to EncryptionKey, as before.
      { vaultInfo: vault, keySize: keySize ?? (name ? undefined : 4096) },
      { ...this.childOpts, parent: this },
    );
  }

  /**
   * Generates a new random password with predefined settings
   * @returns A new RandomPassword instance with 20 characters length, yearly rotation policy, and no special characters
   */
  protected createPassword(props?: RandomPasswordArgs & { name?: string }) {
    props ??= { length: 20, policy: 'yearly', options: { special: false } };
    return new RandomPassword(props.name ?? this.name, props, { parent: this });
  }

  protected createRandomString(props?: RandomStringArgs & { name?: string }) {
    props ??= { type: 'string', length: 10, options: { special: false } };
    return new RandomString(props.name ?? this.name, props, { parent: this });
  }

  private lockFromDeleting() {
    const { protect } = this.opts ?? { protect: false };
    if (!protect) return undefined;

    pulumi.output(this.getOutputs()).apply((o) => {
      const id = o?.id;
      if (!id) return undefined;

      new authorization.ManagementLockByScope(
        `${this.name}-lock`,
        {
          level: 'CanNotDelete',
          scope: id,
          notes: `Lock ${this.name} from DELETE`,
        },
        { dependsOn: this, parent: this, retainOnDelete: true },
      );
    });
  }

  private ensureSecretsOpen(keys: string[]) {
    if (!this._outputsRegistered) return;
    throw new Error(
      `Secret(s) "${keys.join('", "')}" added to "${this.type}:${this.name}" after registerOutputs(); add secrets before registerOutputs() so they reach the vault.`,
    );
  }

  private createVaultSecrets() {
    const { vaultInfo } = this.args;
    if (this._vaultSecretsCreated || Object.keys(this._secrets).length <= 0 || !vaultInfo) return;

    console.log(`\nAdding secrets for ${this.type}:${this.name}`);

    const se: { [key: string]: SecretItemArgs } = {};
    for (const key in this._secrets) {
      se[key] = {
        value: this._secrets[key],
        contentType: `${this.type} ${this.name}`,
      };
    }

    this._vaultSecretsCreated = true;
    const rs = new VaultSecrets(
      this.name,
      {
        vaultInfo,
        secrets: se,
      },
      { ...this.childOpts, parent: this },
    );

    this.vaultSecrets = Object.keys(rs.results).map((k) => pulumi.output(k));
  }

  /**
   * Internal method to handle post-creation secret management
   * Creates vault secrets if any secrets were added during component creation
   */
  private postCreated() {
    this.createVaultSecrets();
    this.lockFromDeleting();
  }
}
