# infraRoleGroup.ts

**File Path:** `azAd/helpers/infraRoleGroup.ts`

## Purpose

PIM settings of a privileged `ROL INFRA` group. Internal to the SRE and MDM roles components. */

## Dependencies

- `@pulumi/azuread`
- `@pulumi/pulumi`
- `../../types`
- `./entraRoles`

## Interfaces

### InfraRolePimArgs

PIM settings of a privileged `ROL INFRA` group. Internal to the SRE and MDM roles components.

### InfraRoleGroupArgs

A fixed, role-assignable `ROL INFRA` group. Internal to the SRE and MDM roles components.

## Functions

### resolveApprovers

`own` approvers when given and not empty, else `global` ones; throws, naming the group, when both are empty.

### createInfraRoleGroup

Creates the group with its Entra roles, standing members and, when `pim` is given, its PIM policy and eligibility.

### approverType

The PIM approver `type` of a user or group object id; any other directory object refuses the deploy.

### createPim

createPim function implementation.

## Exports

- `InfraRolePimArgs`
- `InfraRoleGroupArgs`
- `slug`
- `PLATFORM_ADMIN_GROUP`
- `MDM_ADMIN_GROUP`
- `resolveApprovers`
- `createInfraRoleGroup`
- `approverType`
