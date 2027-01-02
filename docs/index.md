# Documentation Index

Documentation for the npm package `@drunk-pulumi/azure-components`: one page per component, laid out like `src/`. Every group and role the package creates is in the [Access and permissions reference](access-and-permissions.md).

## Entry points

- [ResourceBuilder](ResourceBuilder.md) — the resource group and its foundation: env role groups, vault, logs, disk encryption set, VNet and default identities.
- [AppResources](AppResources.md) — every other Azure resource from one call, wired to the `ResourceBuilder` outputs.
- [EntraIDResources](EntraIDResources.md) — groups, group pairs, app registrations, infra roles and Pulumi deployers in Entra ID.

## aks

- [AzKubernetes](aks/AzKubernetes.md) — an AKS cluster with its own admin/contributor/readOnly groups and app registration.
- [ContainerRegistry](aks/ContainerRegistry.md) — an Azure Container Registry.

## apim

- [Apim](apim/Apim.md) — an API Management service with optional Entra ID sign-in, private networking, logging and products.
- [ApimApi](apim/ApimApi.md) — one API in an API Management service, with its operations, policies, diagnostics and product links.
- [ApimApiSet](apim/ApimApiSet.md) — an API Management version set and the API versions in it.
- [ApimProduct](apim/ApimProduct.md) — an API Management product with its policy, subscriptions and API sets.

## app

- [AppCert](app/AppCert.md) — an App Service domain-validated SSL certificate, written to Key Vault.
- [AppConfig](app/AppConfig.md) — an Azure App Configuration store, with optional replicas in other regions; its connection strings go to Key Vault.
- [AppContainer](app/AppContainer.md) — an Azure Container App, with optional built-in authentication and a resiliency policy.
- [AppContainerEnv](app/AppContainerEnv.md) — an Azure Container Apps managed environment and its optional storage, certificates, Dapr, Java and .NET components and HTTP routes.
- [AppJob](app/AppJob.md) — an Azure Container Apps job.
- [AppService](app/AppService.md) — an App Service plan and its web app, with basic-auth publishing turned off by default.
- [IoTHub](app/IoTHub.md) — an Azure IoT Hub.
- [LogicApp](app/LogicApp.md) — an Azure Logic App workflow and its integration account.
- [SignalR](app/SignalR.md) — an Azure SignalR Service instance, with `SignalR App Server` granted to the default identity.

## azAd

- [AccessReview](azAd/AccessReview.md) — one recurring Entra ID access review per target group, including the groups that grant access to an app.
- [AppRegistration](azAd/AppRegistration.md) — an app registration, its service principal and its app-role groups.
- [AzRole](azAd/AzRole.md) — one Entra ID security group, optionally role-assignable and under PIM.
- [AzSRERoles](azAd/AzSRERoles.md) — the SRE and audit `ROL INFRA` groups.
- [CustomRoles](azAd/CustomRoles.md) — custom Azure RBAC role definitions.
- [GroupRole](azAd/GroupRole.md) — a contributor/readOnly group pair.
- [GroupRoleMember](azAd/GroupRoleMember.md) — adds an identity to an Entra ID group role as a group member.
- [InfraPulumiDeployer](azAd/InfraPulumiDeployer.md) — the identity a pipeline runs Pulumi deployments as.
- [InfraRoles](azAd/InfraRoles.md) — the SRE and MDM groups from one set of inputs.
- [MDMRoles](azAd/MDMRoles.md) — the MDM `ROL INFRA` groups and Intune roles.
- [ReadOnlyAgentApp](azAd/ReadOnlyAgentApp.md) — a read-only Entra ID app for a monitoring agent, with a fixed set of Graph and Azure read grants.
- [RoleAssignment](azAd/RoleAssignment.md) — one Azure role, by name, to one principal.
- [UserAssignedIdentity](azAd/UserAssignedIdentity.md) — an Azure user-assigned managed identity, with optional federated credentials and group memberships.

## common

- [PGPGenerator](common/PGPGenerator.md) — generates a PGP key pair through the `@drunk-pulumi/azure-providers` PGP provider.
- [RandomPassword](common/RandomPassword.md) — generates a random password.
- [RandomString](common/RandomString.md) — generates a random string or UUID.
- [RsGroup](common/RsGroup.md) — a resource group and its env role grants.
- [SshGenerator](common/SshGenerator.md) — generates an SSH key pair through the `@drunk-pulumi/azure-providers` SSH provider.

## database

- [AzSql](database/AzSql.md) — an Azure SQL logical server, its databases and an optional elastic pool.
- [ManagedRedis](database/ManagedRedis.md) — an Azure Managed Redis cluster with one TLS-only database.
- [MySql](database/MySql.md) — an Azure Database for MySQL flexible server and its databases.
- [Postgres](database/Postgres.md) — an Azure Database for PostgreSQL flexible server and its databases.
- [Redis](database/Redis.md) — Azure Cache for Redis. **Deprecated** — use ManagedRedis.

## logs

- [Logs](logs/Logs.md) — a Log Analytics workspace, App Insights and/or log-archive storage, and the group allowed to query them.

## services

- [Automation](services/Automation.md) — an Azure Automation account with its own user-assigned identity.
- [AzSearch](services/AzSearch.md) — an Azure AI Search service; its query keys go to Key Vault.
- [ServiceBus](services/ServiceBus.md) — a Service Bus namespace with queues, topics, subscriptions and its own group pair.

## storage

- [StorageAccount](storage/StorageAccount.md) — an Azure Storage account with optional containers, queues, shares, static website and lifecycle rules.

## vault

- [EncryptionKey](vault/EncryptionKey.md) — a Key Vault key for customer-managed-key encryption.
- [KeyVault](vault/KeyVault.md) — an RBAC-authorized Key Vault with its own contributor/readOnly group pair.
- [VaultSecret](vault/VaultSecret.md) — writes one secret to Key Vault.
- [VaultSecrets](vault/VaultSecrets.md) — writes a set of secrets to Key Vault.

## vm

- [DiskEncryptionSet](vm/DiskEncryptionSet.md) — a Disk Encryption Set backed by a Key Vault key.
- [VirtualMachine](vm/VirtualMachine.md) — a virtual machine, its NIC, and optional schedule, extensions, maintenance and JIT access.

## vnet

- [AzCdn](vnet/AzCdn.md) — classic Azure CDN in front of a static origin. **Deprecated** — use AzFrontDoor.
- [AzFrontDoor](vnet/AzFrontDoor.md) — Azure Front Door Standard/Premium in front of a static origin.
- [Basion](vnet/Basion.md) — an Azure Bastion host.
- [DnsZone](vnet/DnsZone.md) — a public Azure DNS zone, its records and its child zones.
- [Firewall](vnet/Firewall.md) — an Azure Firewall and its firewall policy with rule collection groups.
- [IpAddresses](vnet/IpAddresses.md) — public IP addresses with an optional shared prefix.
- [NetworkPeering](vnet/NetworkPeering.md) — peers two virtual networks, in one direction or both.
- [PrivateDnsZone](vnet/PrivateDnsZone.md) — a private DNS zone, its records and its virtual network links.
- [PrivateEndpoint](vnet/PrivateEndpoint.md) — a private endpoint for an Azure resource and a private DNS zone linked to its virtual network.
- [RouteTable](vnet/RouteTable.md) — a route table and its routes.
- [Vnet](vnet/VirtualNetwork.md) — a virtual network with its subnets, network security group, and optional NAT gateway and flow logs.
- [VpnGateway](vnet/VpnGateway.md) — a zone-redundant VPN gateway with an Azure AD point-to-site client config.

## Guides

- [Common inputs](types.md) — the inputs every component shares.
- [Access and permissions reference](access-and-permissions.md) — every group, its roles, its members and where PIM applies.
- [Availability zones](AVAILABILITY_ZONES.md) — how zones are set for resources in a prd stack.
- [Entra ID Groups for SRE and MDM Teams](azAd/SRE-MDM-Access-Guide.md) — set up the SRE and MDM groups and their manual steps.

## Writing a new component page

Copy the [component page template](templates/component.md) to `docs/<src folder>/<Component>.md`, fill it in from the code, and add its line to this index.
