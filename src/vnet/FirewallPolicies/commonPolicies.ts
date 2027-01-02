import * as pulumi from '@pulumi/pulumi';
import { azureEnv } from '../../helpers';
import { FirewallPolicyBuilder } from './FirewallPolicyBuilder';

export function newFirewallPolicy(name: string, { priority, action }: { priority: number; action: 'Allow' | 'Deny' }) {
  return new FirewallPolicyBuilder(name, { priority, action });
}

export function defaultDeniedPolicies(priority: number = 6001) {
  return new FirewallPolicyBuilder('default-denied', { priority, action: 'Deny' })
    .addAppRule('deny-everything-else', {
      description: 'Default Deny Everything Else',
      protocols: [
        { protocolType: 'Http', port: 80 },
        { protocolType: 'Https', port: 443 },
        { protocolType: 'Mssql', port: 1433 },
      ],
      sourceAddresses: ['*'],
      targetFqdns: ['*'],
    })
    .build();
}

export function allowsCloudflareTunnels({
  name = 'cf-tunnels',
  priority,
  sourceAddresses,
  internalDestinationAddresses,
  internalDestinationPorts,
}: {
  name?: string;
  priority: number;
  sourceAddresses: pulumi.Input<string>[];
  /**Allows tunnels access to these addresses only*/
  internalDestinationAddresses?: pulumi.Input<string>[];
  /**Allows tunnels access to these ports only*/
  internalDestinationPorts?: pulumi.Input<string>[];
}) {
  const builder = new FirewallPolicyBuilder(name, { priority, action: 'Allow' })
    .addNetRule('net', {
      description: 'Allows CF Tunnel to access to Cloudflare.',
      ipProtocols: ['TCP', 'UDP'],
      sourceAddresses,
      destinationAddresses: [
        '198.41.192.167',
        '198.41.192.67',
        '198.41.192.57',
        '198.41.192.107',
        '198.41.192.27',
        '198.41.192.7',
        '198.41.192.227',
        '198.41.192.47',
        '198.41.192.37',
        '198.41.192.77',
        '198.41.200.13',
        '198.41.200.193',
        '198.41.200.33',
        '198.41.200.233',
        '198.41.200.53',
        '198.41.200.63',
        '198.41.200.113',
        '198.41.200.73',
        '198.41.200.43',
        '198.41.200.23',
      ],
      destinationPorts: ['7844'],
    })
    .addAppRule('app', {
      description: 'Allows CF Tunnel to access to Cloudflare.',
      sourceAddresses,
      targetFqdns: [
        'api.cloudflare.com',
        'update.argotunnel.com',
        'api.cftunnel.com',
        'pqtunnels.cloudflareresearch.com',
        '*.cloudflareaccess.com',
      ],
      protocols: [{ protocolType: 'Https', port: 443 }],
    });

  if (internalDestinationAddresses?.length && internalDestinationPorts?.length) {
    builder.addNetRule('internal', {
      description: 'Allows CF Tunnel to access to Internals.',
      ipProtocols: ['TCP'],
      sourceAddresses,
      destinationAddresses: internalDestinationAddresses,
      destinationPorts: internalDestinationPorts,
    });
  }

  return builder.build();
}

/**
 * Egress rules an AKS cluster needs. `privateCluster` drops the public API server FQDN; AKS Automatic uses
 * `privateCluster: true`. DNS and storage are allowed only to the servers and accounts the caller names.
 */
export function allowsAksPolicies({
  name = 'aks',
  priority,
  subnetAddressSpaces,
  privateCluster,
  allowsAcrs,
  dnsServers,
  allowsStorageAccounts,
}: {
  name?: string;
  priority: number;
  privateCluster?: boolean;
  subnetAddressSpaces: Array<pulumi.Input<string>>;
  /** the name of Azure Container registry allows access from Azure AKS */
  allowsAcrs?: pulumi.Input<string>[];
  /** the DNS server IP addresses the nodes may reach on TCP and UDP 53 */
  dnsServers?: pulumi.Input<string>[];
  /** the name of Azure Storage accounts allows access from Azure AKS */
  allowsStorageAccounts?: pulumi.Input<string>[];
}) {
  const builder = new FirewallPolicyBuilder(name, { priority, action: 'Allow' });

  if (dnsServers?.length) {
    builder.addNetRule('dns', {
      description: 'Allows DNS resolution for the cluster nodes',
      ipProtocols: ['TCP', 'UDP'],
      sourceAddresses: subnetAddressSpaces,
      destinationAddresses: dnsServers,
      destinationPorts: ['53'],
    });
  }

  builder.addNetRule('aks-monitor', {
    description: 'This endpoint is used to send metrics data and logs to Azure Monitor and Log Analytics.',
    ipProtocols: ['TCP'],
    sourceAddresses: subnetAddressSpaces,
    destinationAddresses: ['AzureMonitor'],
    destinationPorts: ['443'],
  });

  const targetFqdns: pulumi.Input<string>[] = [
    'mcr.microsoft.com',
    '*.data.mcr.microsoft.com',
    'mcr-0001.mcr-msedge.net',
    'management.azure.com',
    'login.microsoftonline.com',
    'packages.microsoft.com',
    'acs-mirror.azureedge.net',
    'packages.aks.azure.com',
    //Defender for Containers and Monitoring
    '*.ods.opinsights.azure.com',
    '*.oms.opinsights.azure.com',
    '*.cloud.defender.microsoft.com',
    '*.in.applicationinsights.azure.com',
    'dc.services.visualstudio.com',
    '*.monitoring.azure.com',
    'global.handler.control.monitor.azure.com',
    '*.ingest.monitor.azure.com',
    '*.metrics.ingest.monitor.azure.com',
    `${azureEnv.currentRegionCode}.handler.control.monitor.azure.com`,
    //Azure Policy
    'data.policy.core.windows.net',
    'store.policy.core.windows.net',
  ];

  if (!privateCluster) targetFqdns.push(`*.hcp.${azureEnv.currentRegionCode}.azmk8s.io`);
  if (allowsAcrs) {
    allowsAcrs.forEach((acr) => targetFqdns.push(pulumi.interpolate`${acr}.azurecr.io`));
  }
  if (allowsStorageAccounts) {
    allowsStorageAccounts.forEach((stg) => targetFqdns.push(pulumi.interpolate`${stg}.blob.core.windows.net`));
  }

  builder
    //App
    .addAppRule('azure-resources', {
      description: 'Allows pods to access AzureKubernetesService',
      sourceAddresses: subnetAddressSpaces,
      targetFqdns,
      protocols: [{ protocolType: 'Https', port: 443 }],
    });

  return builder;
}
