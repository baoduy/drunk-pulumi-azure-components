import * as compute from '@pulumi/azure-native/compute';
import * as mnc from '@pulumi/azure-native/maintenance';
import * as devtestlab from '@pulumi/azure-native/devtestlab';
import * as nw from '@pulumi/azure-native/network';
import * as inputs from '@pulumi/azure-native/types/input';
import * as pulumi from '@pulumi/pulumi';
import { AzRole, RoleAssignment } from '../azAd';
import { VaultSecrets } from '../vault/VaultSecrets';
import { BaseResourceComponent, CommonBaseArgs } from '../base';
import * as types from '../types';
import { azureEnv, computeHelper, rsHelpers } from '../helpers';

export type VmScheduleType = {
  /** The time zone ID: https://stackoverflow.com/questions/7908343/list-of-timezone-ids-for-use-with-findtimezonebyid-in-c */
  timeZone?: 'Singapore Standard Time' | pulumi.Input<string>;
  /** The format is ISO 8601 Standard ex: 2200 */
  autoShutdownTime: pulumi.Input<string>;
  /** The format is ISO 8601 Standard ex: 0900 */
  autoStartTime?: pulumi.Input<string>;
  emailNotification?: string[];
  webHook?: pulumi.Input<string>;
};

export interface VirtualMachineArgs
  extends
    CommonBaseArgs,
    types.WithEncryptionEnabler,
    types.WithDiskEncryptSet,
    Omit<
      compute.VirtualMachineArgs,
      'osProfile' | 'storageProfile' | 'identity' | 'networkProfile' | 'resourceGroupName' | 'location'
    > {
  osProfile?: Omit<inputs.compute.OSProfileArgs, 'adminPassword' | 'adminUsername'>;
  storageProfile?: Partial<
    Pick<inputs.compute.StorageProfileArgs, 'imageReference' | 'alignRegionalDisksToVMZone' | 'diskControllerType'>
  > & {
    osDisk: Omit<inputs.compute.OSDiskArgs, 'encryptionSettings'>;
    dataDisks?: Omit<inputs.compute.DataDiskArgs, 'managedDisk'>[];
    /**
     * Managed-disk type applied to the OS disk and every data disk.
     * Defaults to `StandardSSD_LRS` (was `Standard_LRS`); set `Standard_LRS` to keep Standard HDD.
     */
    storageAccountType?: compute.StorageAccountTypes;
    securityEncryptionType?: compute.SecurityEncryptionTypes;
  };
  network: {
    subnetId: pulumi.Input<string>;
    nicType?: nw.NetworkInterfaceNicType;
  };
  schedule?: VmScheduleType;
  extensions?: Array<
    Omit<compute.VirtualMachineExtensionArgs, 'location' | 'resourceGroupName' | 'vmName' | 'vmExtensionName'> & {
      name: string;
    }
  >;
  maintenance?: Partial<Pick<mnc.MaintenanceConfigurationArgs, 'recurEvery' | 'maintenanceScope'>> | false;
  /**
   * Creates an Entra group whose members may start, restart and stop this VM on demand and reach it over Bastion.
   * The group is created empty unless `members` is given, so membership can be granted just-in-time
   * from Entra/PIM without a redeploy.
   */
  jitAccess?: {
    members?: pulumi.Input<string>[];
    owners?: pulumi.Input<string>[];
    /** Bastion host the members connect through; without it they get no Reader on the Bastion. */
    bastionId?: pulumi.Input<string>;
    /**
     * Needs `enableResourceIdentity`. Installs AADLoginForWindows (Windows) or AADSSHLoginForLinux (Linux) and grants
     * the group `Virtual Machine Administrator Login` (local admin / sudo), so members sign in with their Entra account
     * (Bastion portal RDP/SSH, or `az ssh vm` on Linux).
     * The extension and the run command below need the VM running while deploying.
     */
    entraLogin?: boolean;
    /**
     * Needs `entraLogin`. Disables the local admin inside the guest (Windows: Disable-LocalUser, Linux: locked and
     * expired, which also stops its SSH keys) and removes its login/password from the vault.
     * Turn it on only after one Entra sign-in has worked. Setting it back to false re-enables the account.
     */
    disableLocalAccount?: boolean;
  };
}

export class VirtualMachine extends BaseResourceComponent<VirtualMachineArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;
  public readonly jitGroup?: types.AsOutput<types.GroupRoleOutput>;

  constructor(name: string, args: VirtualMachineArgs, opts?: pulumi.ComponentResourceOptions) {
    super('VirtualMachine', name, args, opts);
    const { jitAccess } = args;
    if (jitAccess?.disableLocalAccount && !jitAccess.entraLogin)
      throw new Error(`VirtualMachine "${name}": jitAccess.disableLocalAccount needs jitAccess.entraLogin.`);
    if (jitAccess?.entraLogin && !args.enableResourceIdentity)
      throw new Error(`VirtualMachine "${name}": jitAccess.entraLogin needs enableResourceIdentity.`);

    const { vm, nic, login } = this.createVM();
    this.createSchedule(vm);
    this.createExtensions(vm);
    this.createMaintenance(vm);
    this.jitGroup = this.createJitAccess(vm, nic, login);

    this.id = vm.id;
    this.resourceName = vm.name;

    this.registerOutputs();
  }

  public getOutputs(): types.ResourceOutputs {
    return {
      id: this.id,
      resourceName: this.resourceName,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
    };
  }

  private createVM() {
    const {
      rsGroup,
      defaultUAssignedId,
      enableResourceIdentity,
      enableEncryption,
      osProfile,
      storageProfile,
      vaultInfo,
      diskEncryptionSet,
      ...props
    } = this.args;

    const keyEncryption = enableEncryption && !diskEncryptionSet ? this.getEncryptionKey({ name: 'key' }) : undefined;
    const diskEncryption = enableEncryption && !diskEncryptionSet ? this.getEncryptionKey({ name: 'disk' }) : undefined;
    const nic = this.createNetworkInterface();
    const credential = this.createCredentials();

    const storageAccountType = storageProfile?.storageAccountType ?? compute.StorageAccountTypes.StandardSSD_LRS;
    const isWindows = Boolean(osProfile?.windowsConfiguration);
    const defaultVmSize = isWindows ? computeHelper.DEFAULT_X64_VM_SIZE : computeHelper.DEFAULT_ARM_VM_SIZE;

    // hardwareProfile/imageReference/securityProfile are pulumi.Input<T> on the base args type, so their
    // sub-fields (vmSize/sku/offer) can only be read inside .apply() — never synchronously.
    const hardwareProfile = pulumi.output(props.hardwareProfile ?? {}).apply((hp) => ({
      ...hp,
      vmSize: hp?.vmSize ?? defaultVmSize,
    }));

    const imageReference = pulumi.all([props.hardwareProfile, storageProfile?.imageReference]).apply(([hp, ref]) => {
      if (ref) return ref;
      // hp.vmSize is already resolved here (pulumi.all unwraps nested Outputs); isArmSize just needs a string.
      const size = typeof hp?.vmSize === 'string' ? hp.vmSize : defaultVmSize;
      return isWindows ? computeHelper.getDefaultWindowsImage() : computeHelper.getDefaultLinuxImage(size);
    });

    // Trusted launch requires a gen2 image. No engineer-supplied ref means the package's own
    // (always gen2) default image will be used. An engineer-supplied ref is gen2-capable when it
    // carries a gen2 marker, or is exactly one of the package's own default images — anything else
    // (a known gen1 image, or a reference this code can't classify, e.g. id-only) degrades safely
    // instead of sending `securityType: 'TrustedLaunch'` for an image Azure will reject it on.
    const securityProfile = pulumi.all([storageProfile?.imageReference, props.securityProfile]).apply(([ref, sec]) => {
      // Host encryption answers two Defender controls ('VMs ... should have encryption at host enabled'
      // and, for Windows, 'should enable Azure Disk Encryption or EncryptionAtHost'), so it is on unless
      // the caller passes `encryptionAtHost: false`. It is merged into a caller-supplied profile rather
      // than dropped with it. Azure needs `Microsoft.Compute/EncryptionAtHost` registered on the
      // subscription, a size that supports it, and — on a VM that already exists — a deallocated VM.
      const encryptionAtHost = sec?.encryptionAtHost ?? true;
      if (sec) return { ...sec, encryptionAtHost };
      const sku = typeof ref?.sku === 'string' ? ref.sku.toLowerCase() : '';
      const offer = typeof ref?.offer === 'string' ? ref.offer.toLowerCase() : '';
      const hasGen2Marker =
        sku.includes('-g2') || sku.includes('gen2') || offer.includes('-g2') || offer.includes('gen2');
      const isGen2Capable = !ref || hasGen2Marker || computeHelper.isPackageDefaultImage(ref);
      return isGen2Capable ? { ...computeHelper.DEFAULT_TRUSTED_LAUNCH, encryptionAtHost } : { encryptionAtHost };
    });

    const vm = new compute.VirtualMachine(
      this.name,
      {
        ...props,
        ...rsGroup,

        // A VM is a single-zone resource (unlike scale sets/AKS pools) — never default to 3 zones.
        zones: props.zones ?? (azureEnv.isPrd ? ['1'] : undefined),

        hardwareProfile,

        identity:
          enableResourceIdentity || defaultUAssignedId
            ? {
                type: defaultUAssignedId
                  ? enableResourceIdentity
                    ? compute.ResourceIdentityType.SystemAssigned_UserAssigned
                    : compute.ResourceIdentityType.UserAssigned
                  : compute.ResourceIdentityType.SystemAssigned,
                userAssignedIdentities: defaultUAssignedId ? [defaultUAssignedId.id] : undefined,
              }
            : undefined,

        networkProfile: {
          networkInterfaces: [{ id: nic.id, primary: true }],
        },
        //az feature register --name EncryptionAtHost  --namespace Microsoft.Compute
        securityProfile,
        osProfile: {
          ...osProfile,
          adminUsername: credential.login,
          adminPassword: credential.pass,

          windowsConfiguration: osProfile?.windowsConfiguration
            ? {
                enableAutomaticUpdates: true,
                patchSettings: {
                  assessmentMode: compute.WindowsPatchAssessmentMode.AutomaticByPlatform,
                  enableHotpatching: true,
                  automaticByPlatformSettings: {
                    bypassPlatformSafetyChecksOnUserSchedule: false,
                    rebootSetting: 'IfRequired',
                  },
                  patchMode: compute.WindowsVMGuestPatchMode.AutomaticByPlatform,
                },
                ...osProfile.windowsConfiguration,
              }
            : undefined,

          linuxConfiguration: osProfile?.linuxConfiguration
            ? {
                patchSettings: {
                  patchMode: compute.LinuxVMGuestPatchMode.AutomaticByPlatform,
                  assessmentMode: compute.LinuxPatchAssessmentMode.AutomaticByPlatform,
                },
                ...osProfile.linuxConfiguration,
              }
            : undefined,
        },
        storageProfile: {
          ...storageProfile,
          imageReference,
          osDisk: {
            ...(storageProfile?.osDisk ?? { createOption: compute.DiskCreateOptionTypes.FromImage }),

            encryptionSettings:
              diskEncryption && keyEncryption
                ? {
                    diskEncryptionKey: diskEncryption
                      ? {
                          secretUrl: pulumi.interpolate`${diskEncryption.vaultUrl}/secrets/${diskEncryption.keyName}/${diskEncryption.version}`,
                          sourceVault: {
                            id: vaultInfo!.id,
                          },
                        }
                      : undefined,
                    keyEncryptionKey: keyEncryption
                      ? {
                          keyUrl: pulumi.interpolate`${keyEncryption.vaultUrl}/keys/${keyEncryption.keyName}/${keyEncryption.version}`,
                          sourceVault: {
                            id: vaultInfo!.id,
                          },
                        }
                      : undefined,
                    enabled: enableEncryption,
                  }
                : undefined,

            managedDisk: {
              diskEncryptionSet:
                enableEncryption && diskEncryptionSet
                  ? {
                      id: diskEncryptionSet.id,
                    }
                  : undefined,

              securityProfile: storageProfile?.securityEncryptionType
                ? {
                    diskEncryptionSet: enableEncryption && diskEncryptionSet ? { id: diskEncryptionSet.id } : undefined,
                    securityEncryptionType: storageProfile.securityEncryptionType,
                  }
                : undefined,
              storageAccountType,
            },
          },

          dataDisks: storageProfile?.dataDisks
            ? storageProfile.dataDisks.map((d) => ({
                ...d,
                managedDisk: {
                  diskEncryptionSet:
                    enableEncryption && diskEncryptionSet
                      ? {
                          id: diskEncryptionSet.id,
                        }
                      : undefined,
                  securityProfile: storageProfile?.securityEncryptionType
                    ? {
                        diskEncryptionSet:
                          enableEncryption && diskEncryptionSet ? { id: diskEncryptionSet.id } : undefined,
                        securityEncryptionType: storageProfile.securityEncryptionType,
                      }
                    : undefined,
                  storageAccountType,
                },
              }))
            : [],
        },
      },
      {
        ...this.opts,
        parent: this,
      },
    );

    return { vm, nic, login: credential.login };
  }

  private createCredentials() {
    const adminLogin = pulumi.interpolate`${this.name}-admin-${
      this.createRandomString({ type: 'string', length: 6 }).value
    }`.apply((s) => rsHelpers.removeDashes(s.substring(0, 20)));

    const password = this.createPassword();

    // Not addSecrets: these must not be retained, so disableLocalAccount deletes them from the vault.
    if (this.args.vaultInfo && !this.args.jitAccess?.disableLocalAccount) {
      const contentType = `VirtualMachine ${this.name}`; // the value addSecrets used, so the stored secrets do not diff
      new VaultSecrets(
        this.name,
        {
          vaultInfo: this.args.vaultInfo,
          secrets: { login: { value: adminLogin, contentType }, pass: { value: password.value, contentType } },
        },
        { ...this.childOpts, parent: this, retainOnDelete: false },
      );
    }

    return { login: adminLogin, pass: password.value };
  }

  private createNetworkInterface() {
    const { rsGroup, network } = this.args;
    return new nw.NetworkInterface(
      this.name,
      {
        ...rsGroup,
        ipConfigurations: [{ name: 'ipconfig', subnet: { id: network.subnetId }, primary: true }],
        nicType: network.nicType ?? nw.NetworkInterfaceNicType.Standard,
      },
      { ...this.childOpts, parent: this },
    );
  }

  /**
   * Bastion checks Reader on the VM, its NIC and the Bastion host itself. Start, restart, powerOff and
   * deallocate come from the built-in power on/off role, without the delete and disk rights that
   * Virtual Machine Contributor would also hand over.
   */
  private createJitAccess(vm: compute.VirtualMachine, nic: nw.NetworkInterface, login: pulumi.Output<string>) {
    const { jitAccess } = this.args;
    if (!jitAccess) return undefined;

    const group = new AzRole(
      `${this.name} jit`,
      {
        members: jitAccess.members,
        owners: jitAccess.owners,
        description: `Just-in-time power and Bastion access to ${this.name}`,
      },
      { ...this.childOpts, parent: this },
    );

    const grants: Array<{ suffix: string; scope: pulumi.Input<string>; roleName: string }> = [
      // a new suffix, so the old start-only assignment is replaced rather than its role changed in place
      { suffix: 'power', scope: vm.id, roleName: 'Desktop Virtualization Power On Off Contributor' },
      { suffix: 'vm-reader', scope: vm.id, roleName: 'Reader' },
      { suffix: 'nic-reader', scope: nic.id, roleName: 'Reader' },
    ];
    if (jitAccess.bastionId) {
      grants.push({ suffix: 'bastion-reader', scope: jitAccess.bastionId, roleName: 'Reader' });
    }
    if (jitAccess.entraLogin) {
      grants.push({ suffix: 'admin-login', scope: vm.id, roleName: 'Virtual Machine Administrator Login' });
      this.createEntraLogin(vm, login);
    }

    grants.forEach(({ suffix, scope, roleName }) => {
      new RoleAssignment(
        `${this.name}-jit-${suffix}`,
        {
          roleName,
          scope,
          principalId: group.group.objectId,
          // a just-created group has not replicated yet: without this the assignment fails PrincipalNotFound
          principalType: 'Group',
        },
        // only a VM-scoped assignment goes with the VM: the NIC and Bastion ones must be deleted explicitly
        { ...this.childOpts, parent: this, dependsOn: group, deletedWith: scope === vm.id ? vm : undefined },
      );
    });

    return group.getOutputs();
  }

  /**
   * The extension joins the VM to Entra through its system-assigned identity. The local admin cannot be
   * removed from `osProfile` (Azure requires it and it is immutable), so it is switched off inside the guest.
   * Break-glass: set disableLocalAccount back to false, or use "Reset password" in the portal.
   */
  private createEntraLogin(vm: compute.VirtualMachine, login: pulumi.Output<string>) {
    const { rsGroup, jitAccess, osProfile } = this.args;
    const isWindows = Boolean(osProfile?.windowsConfiguration);
    const disable = Boolean(jitAccess?.disableLocalAccount);
    const ext = isWindows
      ? { type: 'AADLoginForWindows', typeHandlerVersion: '2.2' }
      : { type: 'AADSSHLoginForLinux', typeHandlerVersion: '1.0' };

    const extension = new compute.VirtualMachineExtension(
      `${this.name}-aad-login`,
      {
        ...rsGroup,
        vmName: vm.name,
        vmExtensionName: ext.type,
        publisher: 'Microsoft.Azure.ActiveDirectory',
        ...ext,
        autoUpgradeMinorVersion: true,
      },
      { ...this.childOpts, parent: this, dependsOn: vm, deletedWith: vm },
    );

    // Linux: -L locks the password, -e 1 expires the account so its SSH keys stop working too.
    const script = isWindows
      ? pulumi.interpolate`${disable ? 'Disable-LocalUser' : 'Enable-LocalUser'} -Name '${login}' -ErrorAction Stop`
      : pulumi.interpolate`usermod ${disable ? '-L -e 1' : "-U -e ''"} '${login}'`;
    new compute.VirtualMachineRunCommandByVirtualMachine(
      `${this.name}-local-account`,
      {
        ...rsGroup,
        vmName: vm.name,
        runCommandName: 'local-account',
        source: { script },
        treatFailureAsDeploymentFailure: true,
      },
      { ...this.childOpts, parent: this, dependsOn: extension, deletedWith: vm },
    );
  }

  private createSchedule(vm: compute.VirtualMachine) {
    const { rsGroup, schedule } = this.args;
    if (!schedule) return;

    vm.name.apply((n) => {
      if (schedule.autoShutdownTime) {
        new devtestlab.GlobalSchedule(
          `shutdown-computevm-${n}`,
          {
            ...rsGroup,
            name: `shutdown-computevm-${n}`,
            dailyRecurrence: { time: schedule.autoShutdownTime },

            timeZoneId: schedule.timeZone,
            status: 'Enabled',
            targetResourceId: vm.id,
            taskType: 'ComputeVmShutdownTask',

            notificationSettings: {
              status: schedule.webHook || schedule.emailNotification ? 'Enabled' : 'Disabled',
              emailRecipient: schedule.emailNotification?.join(';'),
              notificationLocale: 'en',
              timeInMinutes: 30,
              webhookUrl: schedule.webHook,
            },
          },
          { dependsOn: vm, parent: this, deleteBeforeReplace: true, deletedWith: vm },
        );
      }

      if (schedule.autoStartTime) {
        new devtestlab.GlobalSchedule(
          `startup-computevm-${n}`,
          {
            ...rsGroup,
            name: `startup-computevm-${n}`,
            dailyRecurrence: { time: schedule.autoStartTime },

            timeZoneId: schedule.timeZone,
            status: 'Enabled',
            targetResourceId: vm.id,
            taskType: 'ComputeVmStartupTask',

            notificationSettings: {
              status: schedule.webHook || schedule.emailNotification ? 'Enabled' : 'Disabled',
              emailRecipient: schedule.emailNotification?.join(';'),
              notificationLocale: 'en',
              timeInMinutes: 30,
              webhookUrl: schedule.webHook,
            },
          },
          { dependsOn: vm, parent: this, deleteBeforeReplace: true, deletedWith: vm },
        );
      }
    });
  }

  private createExtensions(vm: compute.VirtualMachine) {
    const { rsGroup, extensions } = this.args;
    if (!extensions) return extensions;
    extensions.map(
      (ex) =>
        new compute.VirtualMachineExtension(
          `${this.name}-${ex.name}`,
          {
            ...ex,
            ...rsGroup,
            vmExtensionName: ex.name,
            vmName: vm.name,
          },
          { dependsOn: vm, parent: this },
        ),
    );
  }

  private createMaintenance(vm: compute.VirtualMachine) {
    const { rsGroup, maintenance, osProfile, schedule } = this.args;
    if (maintenance === false) return;

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const startDate = tomorrow.toISOString().split('T')[0];

    const scope = maintenance?.maintenanceScope ?? mnc.MaintenanceScope.OSImage;

    let duration = '04:00';
    if (scope === mnc.MaintenanceScope.InGuestPatch) {
      duration = '04:00';
    } else if (scope === mnc.MaintenanceScope.OSImage) {
      duration = '08:00';
    } else if (scope === mnc.MaintenanceScope.Resource) {
      duration = '05:00';
    }

    const config = new mnc.MaintenanceConfiguration(
      `${this.name}-maintenance`,
      {
        ...rsGroup,
        maintenanceScope: scope,
        installPatches:
          scope == mnc.MaintenanceScope.InGuestPatch
            ? {
                windowsParameters: osProfile?.windowsConfiguration
                  ? {
                      classificationsToInclude: ['Critical', 'Security', 'UpdateRollup', 'FeaturePack', 'ServicePack'],
                      excludeKbsRequiringReboot: false,
                    }
                  : undefined,
                linuxParameters: osProfile?.linuxConfiguration
                  ? {
                      classificationsToInclude: ['Critical', 'Security', 'UpdateRollup', 'FeaturePack', 'ServicePack'],
                    }
                  : undefined,
              }
            : undefined,
        timeZone: schedule?.timeZone ?? 'Singapore Standard Time',
        visibility: 'Custom',
        startDateTime: `${startDate} 00:00`,
        duration,
        recurEvery: maintenance?.recurEvery ?? '1Week Saturday,Sunday',
        extensionProperties: {
          InGuestPatchMode: 'User',
        },
      },
      {
        dependsOn: vm,
        parent: this,
        deletedWith: vm,
        deleteBeforeReplace: true,
        replaceOnChanges: ['maintenanceScope'],
      },
    );

    return new mnc.ConfigurationAssignment(
      `${this.name}-maintenance-assignment`,
      {
        ...rsGroup,
        resourceName: vm.name,
        maintenanceConfigurationId: config.id,
        resourceId: vm.id,
        resourceType: 'virtualMachines',
        providerName: 'Microsoft.Compute',
      },
      { dependsOn: [vm, config], parent: this, deletedWith: config, deleteBeforeReplace: true },
    );
  }
}
