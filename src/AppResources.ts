import * as pulumi from '@pulumi/pulumi';
import * as types from './types';
import { BaseComponent, CommonBaseArgs } from './base';
import { getComponentResourceType } from './base/helpers';
import { StorageAccount, StorageAccountArgs } from './storage';
import { Automation, AutomationArgs, AzSearch, AzSearchArgs, ServiceBus, ServiceBusArgs } from './services';
import { Apim, ApimArgs } from './apim';
import { AzKubernetes, AzKubernetesArgs, ContainerRegistry, ContainerRegistryArgs } from './aks';
import { VirtualMachine, VirtualMachineArgs } from './vm';
import {
  AppCert,
  AppCertArgs,
  AppConfig,
  AppConfigArgs,
  AppContainerEnv,
  AppContainerEnvArgs,
  AppService,
  AppServiceArgs,
  IoTHub,
  IoTHubArgs,
  LogicApp,
  LogicAppArgs,
  SignalR,
  SignalRArgs,
} from './app';
import {
  AzSql,
  AzSqlArgs,
  ManagedRedis,
  ManagedRedisArgs,
  MySql,
  MySqlArgs,
  Postgres,
  PostgresArgs,
  Redis,
  RedisArgs,
} from './database';
import { KeyVault, KeyVaultArgs } from './vault';

/**
 * `network` is shared: every child (and the `vaultCreate` vault) whose slot has no `network` of its own uses it.
 * `aks` and `virtualMachine` never get it, because their network settings have a different shape.
 */
export interface AppResourcesArgs
  extends CommonBaseArgs, types.WithNetworkArgs, types.WithEncryptionEnabler, types.WithDiskEncryptSet {
  vaultCreate?: types.WithName & Partial<KeyVaultArgs>;
  storageAccount?: types.WithName & Partial<StorageAccountArgs>;
  serviceBus?: types.WithName & Partial<ServiceBusArgs> & Pick<ServiceBusArgs, 'sku' | 'disableLocalAuth'>;
  automation?: types.WithName & Partial<AutomationArgs>;
  azSearch?: types.WithName & Partial<AzSearchArgs> & Pick<AzSearchArgs, 'sku'>;
  apim?: types.WithName & Partial<ApimArgs> & Pick<ApimArgs, 'sku' | 'disableSignIn'>;
  appCert?: types.WithName & Partial<AppCertArgs> & Pick<AppCertArgs, 'domain' | 'productType'>;
  appConfig?: types.WithName & Partial<AppConfigArgs>;
  appContainerEnv?: types.WithName & Partial<AppContainerEnvArgs>;
  appService?: types.WithName & Partial<AppServiceArgs> & Pick<AppServiceArgs, 'webApps'>;
  containerRegistry?: types.WithName & Partial<ContainerRegistryArgs> & Pick<ContainerRegistryArgs, 'sku'>;
  aks?: types.WithName & Partial<AzKubernetesArgs> & Pick<AzKubernetesArgs, 'features'>;
  virtualMachine?: types.WithName & Partial<VirtualMachineArgs> & Pick<VirtualMachineArgs, 'network'>;
  iotHub?: types.WithName & Partial<IoTHubArgs> & Pick<IoTHubArgs, 'sku'>;
  logicApp?: types.WithName & Partial<LogicAppArgs> & Pick<LogicAppArgs, 'integrationAccount' | 'workflow'>;
  signalR?: types.WithName & Partial<SignalRArgs> & Pick<SignalRArgs, 'sku'>;
  azSql?: types.WithName & Partial<AzSqlArgs> & Pick<AzSqlArgs, 'administrators'>;
  mySql?: types.WithName &
    Partial<MySqlArgs> &
    Pick<MySqlArgs, 'sku' | 'administratorLogin' | 'enableAzureADAdmin' | 'version'>;
  postgres?: types.WithName &
    Partial<PostgresArgs> &
    Pick<PostgresArgs, 'sku' | 'administratorLogin' | 'enableAzureADAdmin' | 'version'>;
  /**
   * @deprecated Azure Cache for Redis retires (Basic, Standard and Premium on 30 Sep 2028). Use `managedRedis`
   * (Azure Managed Redis) instead.
   */
  redis?: types.WithName & Partial<RedisArgs> & Pick<RedisArgs, 'sku' | 'disableAccessKeyAuthentication'>;
  /** Give it its own `name` while `redis` is still in the stack, else both write the same vault secrets. */
  managedRedis?: types.WithName & Partial<ManagedRedisArgs>;
}

export class AppResources extends BaseComponent<AppResourcesArgs> {
  public readonly storage?: StorageAccount;
  public readonly automation?: Automation;
  public readonly azSearch?: AzSearch;
  public readonly appCert?: AppCert;
  public readonly appConfig?: AppConfig;
  public readonly appContainerEnv?: AppContainerEnv;
  public readonly appService?: AppService;
  public readonly containerRegistry?: ContainerRegistry;
  public readonly aks?: AzKubernetes;
  public readonly virtualMachine?: VirtualMachine;
  public readonly iotHub?: IoTHub;
  public readonly logicApp?: LogicApp;
  public readonly signalR?: SignalR;
  public readonly azSql?: AzSql;
  public readonly mySql?: MySql;
  public readonly postgres?: Postgres;
  /** @deprecated Azure Cache for Redis retires (Basic, Standard and Premium on 30 Sep 2028); use `managedRedis`. */
  public readonly redis?: Redis;
  public readonly managedRedis?: ManagedRedis;
  public serviceBus?: ServiceBus;
  public apim?: Apim;
  public vaultInfo?: types.VaultInfoOutputs;

  constructor(name: string, args: AppResourcesArgs, opts?: pulumi.ComponentResourceOptions) {
    super(getComponentResourceType('AppResources'), name, args, opts);
    const {
      apim,
      storageAccount,
      serviceBus,
      automation,
      azSearch,
      appCert,
      appConfig,
      appContainerEnv,
      appService,
      containerRegistry,
      aks,
      virtualMachine,
      iotHub,
      logicApp,
      signalR,
      azSql,
      mySql,
      postgres,
      redis,
      managedRedis,
      // Read by createVault() only; must not leak into the child components via `others`.
      vaultCreate: _vaultCreate,
      ...others
    } = args;

    this.vaultInfo = this.createVault();
    this.apim = this.createChild(apim, others, Apim);
    this.storage = this.createChild(storageAccount, others, StorageAccount);
    this.serviceBus = this.createChild(serviceBus, others, ServiceBus);
    this.automation = this.createChild(automation, others, Automation);
    this.azSearch = this.createChild(azSearch, others, AzSearch);
    this.appCert = this.createChild(appCert, others, AppCert);
    this.appConfig = this.createChild(appConfig, others, AppConfig);
    this.appContainerEnv = this.createChild(appContainerEnv, others, AppContainerEnv);

    // AKS and VM define `network` differently; AppService also spreads its args into the plan resource.
    const { network: _network, ...noNetworkArgs } = others;
    const { enableEncryption: _enc, diskEncryptionSet: _des, ...baseArgs } = noNetworkArgs;
    this.appService = this.createChild(appService, baseArgs, AppService);
    this.containerRegistry = this.createChild(containerRegistry, others, ContainerRegistry);
    this.aks = this.createChild(aks, noNetworkArgs, AzKubernetes);
    this.virtualMachine = this.createChild(virtualMachine, noNetworkArgs, VirtualMachine);
    this.iotHub = this.createChild(iotHub, others, IoTHub);
    this.logicApp = this.createChild(logicApp, others, LogicApp);
    this.signalR = this.createChild(signalR, others, SignalR);
    this.azSql = this.createChild(azSql, others, AzSql);
    this.mySql = this.createChild(mySql, others, MySql);
    this.postgres = this.createChild(postgres, others, Postgres);
    this.redis = this.createChild(redis, others, Redis);
    this.managedRedis = this.createChild(managedRedis, others, ManagedRedis);

    this.registerOutputs();
  }

  getOutputs() {
    return {
      vaultInfo: this.vaultInfo,
      apim: this.apim?.getOutputs(),
      storage: this.storage?.getOutputs(),
      serviceBus: this.serviceBus?.getOutputs(),
      automation: this.automation?.getOutputs(),
      azSearch: this.azSearch?.getOutputs(),
      appCert: this.appCert?.getOutputs(),
      appConfig: this.appConfig?.getOutputs(),
      appContainerEnv: this.appContainerEnv?.getOutputs(),
      appService: this.appService?.getOutputs(),
      containerRegistry: this.containerRegistry?.getOutputs(),
      aks: this.aks?.getOutputs(),
      virtualMachine: this.virtualMachine?.getOutputs(),
      iotHub: this.iotHub?.getOutputs(),
      logicApp: this.logicApp?.getOutputs(),
      signalR: this.signalR?.getOutputs(),
      azSql: this.azSql?.getOutputs(),
      mySql: this.mySql?.getOutputs(),
      postgres: this.postgres?.getOutputs(),
      redis: this.redis?.getOutputs(),
      managedRedis: this.managedRedis?.getOutputs(),
    };
  }

  /** The child component `args` configures, named `args.name` or this component's name; `undefined` without `args`. */
  private createChild<C extends types.WithName, B, R>(
    args: C | undefined,
    base: B,
    Component: new (
      name: string,
      args: B & C & { vaultInfo?: types.VaultInfoOutputs },
      opts: pulumi.ComponentResourceOptions,
    ) => R,
  ): R | undefined {
    if (!args) return undefined;
    return new Component(
      args.name ?? this.name,
      { ...base, ...args, vaultInfo: this.vaultInfo },
      { ...this.childOpts, parent: this },
    );
  }

  private createVault(): types.VaultInfoOutputs | undefined {
    const { rsGroup, groupRoles, vaultInfo, vaultCreate, network, defaultUAssignedId } = this.args;
    if (vaultInfo)
      return {
        resourceName: pulumi.output(vaultInfo.resourceName),
        id: pulumi.output(vaultInfo.id),
        resourceGroupName: pulumi.output(vaultInfo.resourceGroupName),
        groupRoles: vaultInfo.groupRoles ? pulumi.output(vaultInfo.groupRoles) : undefined,
      };

    if (!vaultCreate) return undefined;
    return new KeyVault(
      vaultCreate.name ?? this.name,
      { network, defaultUAssignedId, ...vaultCreate, rsGroup: rsGroup, groupRoles: groupRoles },
      {
        ...this.childOpts,
        parent: this,
      },
    ).getOutputs();
  }
}
