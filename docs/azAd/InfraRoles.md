# InfraRoles.ts

**File Path:** `azAd/InfraRoles.ts`

## Purpose

Arguments of {@link InfraRoles}. `enablePIM`, `approvers` and `owners` are passed to both components. */

## Dependencies

- `@pulumi/pulumi`
- `../base`
- `../base/helpers`
- `./AzSRERoles`
- `./helpers/infraRoleGroup`
- `./MDMRoles`

## Classes

### InfraRoles

Creates the SRE and MDM roles components from one set of inputs and returns both sets of groups.

## Interfaces

### InfraRolesArgs

InfraRolesArgs interface definition.

## Types

### SharedRoleArgs

SharedRoleArgs type definition.

## Exports

- `InfraRolesArgs`
- `InfraRoles`
