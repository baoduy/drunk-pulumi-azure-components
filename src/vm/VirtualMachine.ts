import * as compute from '@pulumi/azure-native/compute';
import * as mnc from '@pulumi/azure-native/maintenance';
import * as devtestlab from '@pulumi/azure-native/devtestlab';
import * as nw from '@pulumi/azure-native/network';
import * as inputs from '@pulumi/azure-native/types/input';
import * as pulumi from '@pulumi/pulumi';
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
}

export class VirtualMachine extends BaseResourceComponent<VirtualMachineArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;

  constructor(name: string, args: VirtualMachineArgs, opts?: pulumi.ComponentResourceOptions) {
    super('VirtualMachine', name, args, opts);

    const vm = this.createVM();
    this.createSchedule(vm);
    this.createExtensions(vm);
    this.createMaintenance(vm);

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
      vmSize: hp.vmSize ?? defaultVmSize,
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
      if (sec) return sec;
      const sku = typeof ref?.sku === 'string' ? ref.sku.toLowerCase() : '';
      const offer = typeof ref?.offer === 'string' ? ref.offer.toLowerCase() : '';
      const hasGen2Marker =
        sku.includes('-g2') || sku.includes('gen2') || offer.includes('-g2') || offer.includes('gen2');
      const isGen2Capable = !ref || hasGen2Marker || computeHelper.isPackageDefaultImage(ref);
      return isGen2Capable
        ? { ...computeHelper.DEFAULT_TRUSTED_LAUNCH, encryptionAtHost: enableEncryption ? true : undefined }
        : { encryptionAtHost: enableEncryption ? true : undefined };
    });

    return new compute.VirtualMachine(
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
  }

  private createCredentials() {
    const adminLogin = pulumi.interpolate`${this.name}-admin-${
      this.createRandomString({ type: 'string', length: 6 }).value
    }`.apply((s) => rsHelpers.removeDashes(s.substring(0, 20)));

    const password = this.createPassword();

    this.addSecrets({
      login: adminLogin,
      pass: password.value,
    });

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
