import * as pulumi from '@pulumi/pulumi';
import { withStack, restoreStack, Captured } from '../testUtils/pulumiMocks';

// DRK-770 §5: VM compute-size / OS-image / hardening / zone defaults.
// Default test-runtime stack (no override) resolves to a non-prd stack (see zoneHelper.stack.test.ts),
// so every test in the top-level describe below exercises the non-prd path unless noted.

let captured: Captured[];

pulumi.runtime.setMocks({
  newResource: (args: pulumi.runtime.MockResourceArgs) => {
    captured.push({ type: args.type, name: args.name, inputs: args.inputs });
    return { id: `${args.name}_id`, state: { ...args.inputs, name: args.name } };
  },
  call: (args: pulumi.runtime.MockCallArgs) => args.inputs,
});

import { VirtualMachine } from '../../src/vm/VirtualMachine';

async function createVm(props: any) {
  const vm = new VirtualMachine('vm1', {
    rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
    network: { subnetId: 'subnet_id' },
    ...props,
  });
  await pulumi.output(vm.id).promise();
  return captured.find((c) => c.type === 'azure-native:compute:VirtualMachine')!;
}

describe('VirtualMachine — compute size and OS image defaults', () => {
  beforeEach(() => {
    captured = [];
  });

  test('a Linux machine declared bare gets the standard Arm size and Ubuntu Arm image', async () => {
    const vm = await createVm({});
    expect(vm.inputs.hardwareProfile.vmSize).toBe('Standard_D4ps_v6');
    expect(vm.inputs.storageProfile.imageReference).toEqual({
      publisher: 'canonical',
      offer: 'ubuntu-24_04-lts',
      sku: 'server-arm64',
      version: 'latest',
    });
  });

  // Thin spot called out by the spec-review gate: must not ride on the bare-Arm case.
  test('a Linux machine sized Standard_D4as_v6 with no image resolves the x64 Ubuntu sku', async () => {
    const vm = await createVm({ hardwareProfile: { vmSize: 'Standard_D4as_v6' } });
    expect(vm.inputs.hardwareProfile.vmSize).toBe('Standard_D4as_v6');
    expect(vm.inputs.storageProfile.imageReference.sku).toBe('server');
  });

  test('a Windows machine declared bare gets the standard x64 size and Windows 11 image', async () => {
    const vm = await createVm({ osProfile: { windowsConfiguration: {} } });
    expect(vm.inputs.hardwareProfile.vmSize).toBe('Standard_D4as_v6');
    expect(vm.inputs.storageProfile.imageReference).toEqual({
      publisher: 'microsoftwindowsdesktop',
      offer: 'windows-11',
      sku: 'win11-24h2-pro',
      version: 'latest',
    });
  });

  test('a machine with no operating-system settings at all is treated as Linux', async () => {
    const vm = await createVm({});
    expect(vm.inputs.hardwareProfile.vmSize).toBe('Standard_D4ps_v6');
    expect(vm.inputs.storageProfile.imageReference.offer).toBe('ubuntu-24_04-lts');
  });

  test('an engineer-supplied vmSize passes through verbatim and drives the image sku', async () => {
    const vm = await createVm({ hardwareProfile: { vmSize: 'Standard_D2s_v3' } });
    expect(vm.inputs.hardwareProfile.vmSize).toBe('Standard_D2s_v3');
    // Standard_D2s_v3 carries no Arm "p" marker, so the resolved image must be the x64 sku.
    expect(vm.inputs.storageProfile.imageReference.sku).toBe('server');
  });

  test('an engineer-supplied imageReference passes through verbatim', async () => {
    const customImage = { publisher: 'canonical', offer: 'ubuntu-24_04-lts', sku: 'server-gen2', version: 'latest' };
    const vm = await createVm({
      storageProfile: { imageReference: customImage, osDisk: { createOption: 'FromImage' } },
    });
    expect(vm.inputs.storageProfile.imageReference).toEqual(customImage);
  });
});

describe('VirtualMachine — hardening defaults', () => {
  beforeEach(() => {
    captured = [];
  });

  test('a machine declared bare is hardened with trusted launch, secure boot, vTPM and host encryption', async () => {
    const vm = await createVm({});
    expect(vm.inputs.securityProfile).toEqual({
      securityType: 'TrustedLaunch',
      uefiSettings: { secureBootEnabled: true, vTpmEnabled: true },
      encryptionAtHost: true,
    });
  });

  // Two Defender controls ride on encryptionAtHost, and a caller-supplied profile used to drop it.
  test('a caller-supplied security profile keeps its own settings and still gets host encryption', async () => {
    const vm = await createVm({ securityProfile: { securityType: 'Standard' } });
    expect(vm.inputs.securityProfile).toEqual({ securityType: 'Standard', encryptionAtHost: true });
  });

  test('host encryption can still be switched off explicitly', async () => {
    const vm = await createVm({ securityProfile: { securityType: 'Standard', encryptionAtHost: false } });
    expect(vm.inputs.securityProfile).toEqual({ securityType: 'Standard', encryptionAtHost: false });
  });

  // Thin spot called out by the spec-review gate: host encryption must survive alongside hardening.
  test('a machine with encryption switched on keeps host encryption together with secure boot and vTPM', async () => {
    const vm = await createVm({
      enableEncryption: true,
      vaultInfo: { id: 'vault_id', resourceName: 'vault', resourceGroupName: 'rg' },
    });
    expect(vm.inputs.securityProfile).toEqual({
      securityType: 'TrustedLaunch',
      uefiSettings: { secureBootEnabled: true, vTpmEnabled: true },
      encryptionAtHost: true,
    });
  });

  test('a machine on a generation-1 image is not hardened, and the plan still succeeds', async () => {
    const vm = await createVm({
      osProfile: { windowsConfiguration: {} },
      storageProfile: {
        imageReference: { publisher: 'MicrosoftWindowsServer', offer: 'WindowsServer', sku: '2019-Datacenter' },
        osDisk: { createOption: 'FromImage' },
      },
    });
    expect(vm.inputs.securityProfile.securityType).toBeUndefined();
    expect(vm.inputs.securityProfile.uefiSettings).toBeUndefined();
  });

  // Host encryption is the one setting the component adds on top: two Defender controls depend on it,
  // and it is still overridable with an explicit `encryptionAtHost: false`.
  test('a machine keeps the security settings the engineer chose, plus host encryption', async () => {
    const chosenProfile = { uefiSettings: { secureBootEnabled: false } };
    const vm = await createVm({ securityProfile: chosenProfile });
    expect(vm.inputs.securityProfile).toEqual({ ...chosenProfile, encryptionAtHost: true });
  });

  // Review finding 2 (DRK-793): spelling out the package's own default image is not a gen1 image.
  test('an engineer-supplied imageReference equal to the package default is still hardened', async () => {
    const vm = await createVm({
      storageProfile: {
        imageReference: { publisher: 'canonical', offer: 'ubuntu-24_04-lts', sku: 'server-arm64', version: 'latest' },
        osDisk: { createOption: 'FromImage' },
      },
    });
    expect(vm.inputs.securityProfile).toEqual({
      securityType: 'TrustedLaunch',
      uefiSettings: { secureBootEnabled: true, vTpmEnabled: true },
      encryptionAtHost: true,
    });
  });

  // Review finding 3 (DRK-793): an id-only imageReference carries no gen2 marker and cannot be
  // classified, so hardening must degrade (not send TrustedLaunch and risk a gen1 deploy failure).
  test('an id-only imageReference is not hardened, but still honours enableEncryption', async () => {
    const vm = await createVm({
      enableEncryption: true,
      vaultInfo: { id: 'vault_id', resourceName: 'vault', resourceGroupName: 'rg' },
      storageProfile: {
        imageReference: { id: '/subscriptions/sub/resourceGroups/rg/providers/Microsoft.Compute/images/my-image' },
        osDisk: { createOption: 'FromImage' },
      },
    });
    expect(vm.inputs.securityProfile.securityType).toBeUndefined();
    expect(vm.inputs.securityProfile.uefiSettings).toBeUndefined();
    expect(vm.inputs.securityProfile.encryptionAtHost).toBe(true);
  });
});

describe('VirtualMachine — just-in-time access group', () => {
  beforeEach(() => {
    captured = [];
  });

  // The group and its assignments register after vm.id resolves, so let the child registrations drain.
  async function createVmAndSettle(name: string, props: any) {
    const vm = new VirtualMachine(name, {
      rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
      network: { subnetId: 'subnet_id' },
      ...props,
    });
    await pulumi.output(vm.id).promise();
    if (props.jitAccess) await pulumi.output(vm.jitGroup!.objectId).promise();
    const jit = props.jitAccess;
    const expected = jit ? 3 + (jit.bastionId ? 1 : 0) + (jit.entraLogin ? 1 : 0) : 0;
    await waitFor(() => groupAssignments().length >= expected);
    return vm;
  }

  // Grandchildren register after vm.id resolves, and how long that takes depends on what else the
  // suite has queued — so poll instead of guessing a delay.
  async function waitFor(done: () => boolean, timeoutMs = 3000) {
    const deadline = Date.now() + timeoutMs;
    while (!done() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 10));
    await new Promise((r) => setTimeout(r, 20));
  }

  const groupAssignments = () =>
    captured.filter(
      (c) => c.type === 'azure-native:authorization:RoleAssignment' && c.inputs.principalType === 'Group',
    );

  test('no group and no group role assignments unless jitAccess is asked for', async () => {
    const vm = await createVmAndSettle('jit-off', {});
    expect(vm.jitGroup).toBeUndefined();
    expect(captured.filter((c) => c.type === 'azuread:index/group:Group')).toHaveLength(0);
    expect(groupAssignments()).toHaveLength(0);
  });

  test('jitAccess grants start/restart/stop on the VM plus Reader on the VM, its NIC and the Bastion', async () => {
    await createVmAndSettle('jit-full', { jitAccess: { bastionId: 'bastion_id' } });

    expect(captured.filter((c) => c.type === 'azuread:index/group:Group')).toHaveLength(1);

    // the mock ids the VM and its NIC alike, so assert on the grant names, not the scopes
    expect(
      groupAssignments()
        .map((a) => a.name)
        .sort(),
    ).toEqual([
      'jit-full-jit-bastion-reader',
      'jit-full-jit-nic-reader',
      'jit-full-jit-power',
      'jit-full-jit-vm-reader',
    ]);
    expect(groupAssignments().map((a) => a.inputs.scope)).toContain('bastion_id');
  });

  // Azure deletes only VM-scoped assignments with the VM: a deletedWith on the NIC or Bastion ones would orphan them
  test('only the VM-scoped jit grants are deletedWith the VM', async () => {
    const { captureResourceParents } = require('../testUtils/pulumiParentSpy');
    const spy = captureResourceParents();
    try {
      await createVmAndSettle('jit-del', { jitAccess: { bastionId: 'bastion_id' } });
    } finally {
      spy.restore();
    }
    const deletedWith = (suffix: string) =>
      spy.captured.find(
        (c: any) => c.type === 'azure-native:authorization:RoleAssignment' && c.name === `jit-del-jit-${suffix}`,
      )?.opts.deletedWith;
    expect(deletedWith('power')).toBeDefined();
    expect(deletedWith('vm-reader')).toBeDefined();
    expect(deletedWith('nic-reader')).toBeUndefined();
    expect(deletedWith('bastion-reader')).toBeUndefined();
  });

  test('the power grant is the on/off role, not the start-only one', async () => {
    await createVmAndSettle('jit-power', { jitAccess: {} });
    const { getRoleDefinitionByName } = require('../../src/azAd/helpers/rolesBuiltIn');
    const power = groupAssignments().find((a) => a.name === 'jit-power-jit-power');
    expect(power?.inputs.roleDefinitionId).toBe(
      getRoleDefinitionByName('Desktop Virtualization Power On Off Contributor').id,
    );
  });

  const windowsJit = (jitAccess: object) => ({
    osProfile: { windowsConfiguration: {} },
    enableResourceIdentity: true,
    vaultInfo: { id: 'vault_id', resourceName: 'vault', resourceGroupName: 'rg' },
    jitAccess,
  });
  const ofType = (type: string) => captured.filter((c) => c.type === type);
  const runCommandScript = async () => {
    await waitFor(() => ofType('azure-native:compute:VirtualMachineRunCommandByVirtualMachine').length > 0);
    return ofType('azure-native:compute:VirtualMachineRunCommandByVirtualMachine')[0]?.inputs.source.script;
  };

  test('entraLogin installs AADLoginForWindows and grants the group admin login; the local admin stays on', async () => {
    await createVmAndSettle('jit-entra', windowsJit({ entraLogin: true }));

    const ext = ofType('azure-native:compute:VirtualMachineExtension').find((e) => e.name === 'jit-entra-aad-login');
    expect(ext?.inputs).toMatchObject({ publisher: 'Microsoft.Azure.ActiveDirectory', type: 'AADLoginForWindows' });
    expect(groupAssignments().map((a) => a.name)).toContain('jit-entra-jit-admin-login');
    expect(await runCommandScript()).toMatch(/^Enable-LocalUser -Name '/);
  });

  test('disableLocalAccount disables the local admin inside Windows', async () => {
    await createVmAndSettle('jit-nolocal', windowsJit({ entraLogin: true, disableLocalAccount: true }));

    expect(await runCommandScript()).toMatch(/^Disable-LocalUser -Name '.+' -ErrorAction Stop$/);
  });

  const linuxJit = (jitAccess: object) => ({ ...windowsJit(jitAccess), osProfile: { linuxConfiguration: {} } });

  test('entraLogin on Linux installs AADSSHLoginForLinux and grants the group admin login', async () => {
    await createVmAndSettle('jit-linux', linuxJit({ entraLogin: true }));

    const ext = ofType('azure-native:compute:VirtualMachineExtension').find((e) => e.name === 'jit-linux-aad-login');
    expect(ext?.inputs).toMatchObject({
      publisher: 'Microsoft.Azure.ActiveDirectory',
      type: 'AADSSHLoginForLinux',
      vmExtensionName: 'AADSSHLoginForLinux',
    });
    expect(groupAssignments().map((a) => a.name)).toContain('jit-linux-jit-admin-login');
    expect(await runCommandScript()).toMatch(/^usermod -U -e '' '.+'$/);
  });

  test('disableLocalAccount on Linux locks and expires the local admin', async () => {
    await createVmAndSettle('jit-linux-nolocal', linuxJit({ entraLogin: true, disableLocalAccount: true }));

    expect(await runCommandScript()).toMatch(/^usermod -L -e 1 '.+'$/);
  });

  test('disableLocalAccount without entraLogin, or entraLogin without a system identity, is refused', () => {
    expect(
      () =>
        new VirtualMachine('bad1', {
          ...windowsJit({ disableLocalAccount: true }),
          rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
          network: { subnetId: 's' },
        } as any),
    ).toThrow(/needs jitAccess.entraLogin/);
    expect(
      () =>
        new VirtualMachine('bad2', {
          jitAccess: { entraLogin: true },
          rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
          network: { subnetId: 's' },
        } as any),
    ).toThrow(/entraLogin needs enableResourceIdentity/);
  });

  test('without a bastionId the Bastion assignment is left out', async () => {
    await createVmAndSettle('jit-nobastion', { jitAccess: {} });
    expect(groupAssignments()).toHaveLength(3);
    expect(groupAssignments().map((a) => a.inputs.scope)).not.toContain('bastion_id');
  });
});

// DRK-3118: the branches split out of createVM, createExtensions and createMaintenance keep their results.
describe('VirtualMachine — identity, extensions, maintenance window and disk security', () => {
  // Children that depend on the VM register after vm.id resolves: let the last test's ones land before resetting.
  beforeEach(async () => {
    await new Promise((r) => setTimeout(r, 50));
    captured = [];
  });

  async function childrenOf(type: string, count: number) {
    const deadline = Date.now() + 3000;
    while (captured.filter((c) => c.type === type).length < count && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 10));
    return captured.filter((c) => c.type === type);
  }

  const uid = { id: 'uid_id', clientId: 'uid_client', principalId: 'uid_principal', resourceName: 'uid' };

  test.each([
    ['no identity asked for', {}, undefined],
    ['only its own identity', { enableResourceIdentity: true }, { type: 'SystemAssigned' }],
    [
      'only the shared identity',
      { defaultUAssignedId: uid },
      { type: 'UserAssigned', userAssignedIdentities: ['uid_id'] },
    ],
    [
      'both identities',
      { enableResourceIdentity: true, defaultUAssignedId: uid },
      { type: 'SystemAssigned, UserAssigned', userAssignedIdentities: ['uid_id'] },
    ],
  ])('a machine with %s gets the matching identity', async (_, props, expected) => {
    const vm = await createVm(props);
    expect(vm.inputs.identity).toEqual(expected);
  });

  test('each extension is installed on the machine, in the order given', async () => {
    await createVm({
      extensions: [
        {
          name: 'ama',
          publisher: 'Microsoft.Azure.Monitor',
          type: 'AzureMonitorLinuxAgent',
          typeHandlerVersion: '1.0',
        },
        { name: 'dsc', publisher: 'Microsoft.Powershell', type: 'DSC', typeHandlerVersion: '2.77' },
      ],
    });
    const extensions = await childrenOf('azure-native:compute:VirtualMachineExtension', 2);
    expect(extensions.map((e) => [e.name, e.inputs.vmExtensionName, e.inputs.vmName])).toEqual([
      ['vm1-ama', 'ama', 'vm1'],
      ['vm1-dsc', 'dsc', 'vm1'],
    ]);
  });

  test.each([
    [undefined, '08:00'],
    ['OSImage', '08:00'],
    ['Resource', '05:00'],
    ['InGuestPatch', '04:00'],
    ['Extension', '04:00'],
  ])('a maintenance scope of %s gets a %s window', async (maintenanceScope, duration) => {
    await createVm({ maintenance: maintenanceScope ? { maintenanceScope } : undefined });
    const [config] = await childrenOf('azure-native:maintenance:MaintenanceConfiguration', 1);
    expect(config.inputs.duration).toBe(duration);
  });

  test('a machine with encryption and no encryption set gets disk encryption from its disk and key-encryption keys', async () => {
    const vm = await createVm({
      enableEncryption: true,
      vaultInfo: { id: 'vault_id', resourceName: 'vault', resourceGroupName: 'rg' },
    });
    // This file's mocks give the keys no vaultUrl or version, so those parts of the URLs read "undefined".
    expect(vm.inputs.storageProfile.osDisk.encryptionSettings).toEqual({
      diskEncryptionKey: {
        secretUrl: 'undefined/secrets/csp:VaultKeys:vm1-disk-encryptKey/undefined',
        sourceVault: { id: 'vault_id' },
      },
      keyEncryptionKey: {
        keyUrl: 'undefined/keys/csp:VaultKeys:vm1-key-encryptKey/undefined',
        sourceVault: { id: 'vault_id' },
      },
      enabled: true,
    });
  });

  test('a confidential machine with an encryption set links it in the security profile of every disk', async () => {
    const vm = await createVm({
      enableEncryption: true,
      diskEncryptionSet: { id: 'des_id' },
      storageProfile: {
        securityEncryptionType: 'DiskWithVMGuestState',
        dataDisks: [{ lun: 0, createOption: 'Empty' }],
      },
    });
    const securityProfile = { diskEncryptionSet: { id: 'des_id' }, securityEncryptionType: 'DiskWithVMGuestState' };
    expect(vm.inputs.storageProfile.osDisk.managedDisk.securityProfile).toEqual(securityProfile);
    expect(vm.inputs.storageProfile.dataDisks[0].managedDisk.securityProfile).toEqual(securityProfile);
  });

  test('a confidential machine without encryption keeps the security type and links no encryption set', async () => {
    const vm = await createVm({
      diskEncryptionSet: { id: 'des_id' },
      storageProfile: {
        securityEncryptionType: 'DiskWithVMGuestState',
        dataDisks: [{ lun: 0, createOption: 'Empty' }],
      },
    });
    expect(vm.inputs.storageProfile.osDisk.managedDisk).toEqual({
      securityProfile: { securityEncryptionType: 'DiskWithVMGuestState' },
      storageAccountType: 'StandardSSD_LRS',
    });
    expect(vm.inputs.storageProfile.dataDisks[0].managedDisk).toEqual({
      securityProfile: { securityEncryptionType: 'DiskWithVMGuestState' },
      storageAccountType: 'StandardSSD_LRS',
    });
  });
});

describe('VirtualMachine — availability zones', () => {
  const ORIGINAL_STACK = process.env.PULUMI_NODEJS_STACK;
  afterEach(() => restoreStack(ORIGINAL_STACK));

  test('outside prd a machine with no engineer zone gets no zone', async () => {
    captured = [];
    const vm = await createVm({});
    expect(vm.inputs.zones).toBeUndefined();
  });

  test('in prd a machine with no engineer zone is placed in zone 1 and no other', () => {
    const {
      pulumiInstance,
      VirtualMachine: PrdVM,
      captured: prdCaptured,
    } = withStack('prd', (p) => {
      const mod: typeof import('../../src/vm/VirtualMachine') = require('../../src/vm/VirtualMachine');
      return { pulumiInstance: p, VirtualMachine: mod.VirtualMachine };
    });

    const vm = new PrdVM('vm-prd', {
      rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
      network: { subnetId: 'subnet_id' },
    } as any);

    return pulumiInstance
      .output(vm.id)
      .promise()
      .then(() => {
        const created = prdCaptured.find((c) => c.type === 'azure-native:compute:VirtualMachine')!;
        expect(created.inputs.zones).toEqual(['1']);
      });
  });

  test('in prd a machine stating zone 3 is placed in zone 3, verbatim', () => {
    const {
      pulumiInstance,
      VirtualMachine: PrdVM,
      captured: prdCaptured,
    } = withStack('prd', (p) => {
      const mod: typeof import('../../src/vm/VirtualMachine') = require('../../src/vm/VirtualMachine');
      return { pulumiInstance: p, VirtualMachine: mod.VirtualMachine };
    });

    const vm = new PrdVM('vm-prd-z3', {
      rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
      network: { subnetId: 'subnet_id' },
      zones: ['3'],
    } as any);

    return pulumiInstance
      .output(vm.id)
      .promise()
      .then(() => {
        const created = prdCaptured.find((c) => c.type === 'azure-native:compute:VirtualMachine')!;
        expect(created.inputs.zones).toEqual(['3']);
      });
  });
});
