# Component pages

Hand-written pages, one per component: what it is, a working example, and its role map when it creates groups or grants roles. The generator never writes to this folder. Every group and role across components is in the [Access and permissions reference](../access-and-permissions.md).

## Entry points

- [EntraIDResources](EntraIDResources.md) — groups, group pairs, app registrations, infra roles and deployers in Entra ID.
- [ResourceBuilder](ResourceBuilder.md) — the resource group and its foundation: vault, logs, default identity, VNet.
- [AppResources](AppResources.md) — every other Azure resource, wired to the `ResourceBuilder` outputs.

## Entra ID and access

- [AzRole](AzRole.md) — one security group, optionally role-assignable and under PIM.
- [GroupRole](GroupRole.md) — a contributor/readOnly group pair.
- [AppRegistration](AppRegistration.md) — an app registration, its service principal and its app-role groups.
- [InfraPulumiDeployer](InfraPulumiDeployer.md) — the identity a pipeline runs Pulumi deployments as.
- [AzSRERoles](AzSRERoles.md) — the SRE and audit `ROL INFRA` groups.
- [MDMRoles](MDMRoles.md) — the MDM `ROL INFRA` groups and Intune roles.
- [InfraRoles](InfraRoles.md) — the SRE and MDM groups from one set of inputs.
- [RoleAssignment](RoleAssignment.md) — one Azure role, by name, to one principal.
- [RsGroup](RsGroup.md) — a resource group and its env role grants.

## Resources

- [KeyVault](KeyVault.md), [Logs](Logs.md), [AzKubernetes](AzKubernetes.md), [ServiceBus](ServiceBus.md)
- [AzSql](AzSql.md), [Postgres](Postgres.md), [MySql](MySql.md), [ManagedRedis](ManagedRedis.md), [Redis](Redis.md) (deprecated)
- [StorageAccount](StorageAccount.md), [VirtualMachine](VirtualMachine.md), [DiskEncryptionSet](DiskEncryptionSet.md), [Automation](Automation.md)
- [AzFrontDoor](AzFrontDoor.md), [AzCdn](AzCdn.md) (deprecated), [VpnGateway](VpnGateway.md), [IpAddresses](IpAddresses.md)
- [Apim](Apim.md), [SignalR](SignalR.md), [AppCert](AppCert.md)

## Guides

- [Entra ID Groups for SRE and MDM Teams](../azAd/SRE-MDM-Access-Guide.md)
