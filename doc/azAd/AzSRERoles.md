# AzSRERoles.ts

**File Path:** `azAd/AzSRERoles.ts`

## Purpose

Provides az s r e roles functionality and related utilities.

## Dependencies

- `@pulumi/pulumi`
- `../base`
- `../base/helpers`
- `../types`
- `./helpers/infraRoleGroup`
- `./RoleAssignment`

## Classes

### AzSRERoles

The SRE groups 1, 2, 3, 4 and 8 with their Entra roles, Azure roles per subscription and optional PIM.

## Interfaces

### SRESubscription

An Azure subscription the SRE groups get their Azure roles on.

### AzSRERolesArgs

AzSRERolesArgs interface definition.

## Exports

- `SRESubscription`
- `AzSRERolesArgs`
- `AzSRERoles`
