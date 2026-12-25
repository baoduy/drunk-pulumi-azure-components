import * as pulumi from '@pulumi/pulumi';
import { captureResourceParents } from '../testUtils/pulumiParentSpy';

pulumi.runtime.setMocks({
  newResource: (args: pulumi.runtime.MockResourceArgs) => ({
    id: `/subscriptions/s/resourceGroups/rg/providers/x/${args.name}`,
    state: { customDnsConfigs: [{ ipAddresses: ['10.0.0.4'] }], ...args.inputs, name: args.name },
  }),
  call: (args: pulumi.runtime.MockCallArgs) => args.inputs,
});

import { StorageAccount } from '../../src/storage/StorageAccount';

// Azure does not delete a private endpoint with its target, nor a DNS zone with its endpoint, and refuses to
// delete a zone that still has VNet links. With deletedWith Pulumi skips those deletes and orphans them
// (InUseSubnetCannotBeDeleted on the next subnet delete). Record sets do cascade with the zone.
describe('private endpoint teardown', () => {
  test('endpoint, DNS zone and VNet link are deleted explicitly; record sets stay deletedWith the zone', async () => {
    const { captured, restore } = captureResourceParents();
    try {
      const sa = new StorageAccount('sa-pe', {
        rsGroup: { resourceGroupName: 'rg' },
        network: {
          privateLink: {
            subnetInfo: {
              subnetId:
                '/subscriptions/s/resourceGroups/rg/providers/Microsoft.Network/virtualNetworks/vnet/subnets/snet',
            },
          },
        },
      } as any);
      await pulumi.output(sa.id).promise();
      for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));

      const of = (type: string) => captured.filter((c) => c.type === type);
      const mustHave = [
        'drunk:azure:PrivateEndpoint',
        'azure-native:network:PrivateEndpoint',
        'drunk:azure:PrivateDnsZone',
        'azure-native:privatedns:PrivateZone',
        'azure-native:privatedns:VirtualNetworkLink',
      ];
      for (const t of mustHave) {
        expect(of(t).length).toBeGreaterThan(0);
        of(t).forEach((c) => expect(c.opts.deletedWith).toBeUndefined());
      }
      const records = of('azure-native:privatedns:PrivateRecordSet');
      expect(records.length).toBeGreaterThan(0);
      records.forEach((c) => expect(c.opts.deletedWith).toBeDefined());
    } finally {
      restore();
    }
  }, 15000);
});
