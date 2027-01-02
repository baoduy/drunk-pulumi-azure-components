/**
 * Shared arrange for the DRK-2829 SRE, MDM and Infra role acceptance tests (test infrastructure only).
 *
 * Every deploy runs under stack "dev". An Entra group's objectId is `<resource name>_oid`, a resource's id
 * `<resource name>_id`. Groups are found by their display name, never by resource name.
 */
import { Captured, withStack } from '../testUtils/pulumiMocks';
import { drain, groupOidState, ofType, rolesGranted } from '../testUtils/roleHarness';

export const GROUP = 'azuread:index/group:Group';
export const MEMBER = 'azuread:index/groupMember:GroupMember';
export const DIRECTORY_ROLE = 'azuread:index/directoryRoleAssignment:DirectoryRoleAssignment';
export const PIM_POLICY = 'azuread:index/groupRoleManagementPolicy:GroupRoleManagementPolicy';
export const PIM_ELIGIBILITY =
  'azuread:index/privilegedAccessGroupEligibilitySchedule:PrivilegedAccessGroupEligibilitySchedule';
export const AZURE_ASSIGNMENT = 'azure-native:authorization:RoleAssignment';
export const DYNAMIC = 'pulumi-nodejs:dynamic:Resource';

/** Spec §3 groups: display name → description from the guide. */
export const G = {
  reader: 'ROL INFRA AZ-SRE-READER',
  nonProdOperator: 'ROL INFRA AZ-SRE-NONPROD-OPERATOR',
  prodOperator: 'ROL INFRA AZ-SRE-PROD-OPERATOR',
  platformAdmin: 'ROL INFRA AZ-SRE-PLATFORM-ADMIN',
  helpdesk: 'ROL INFRA MDM-HELPDESK',
  engineer: 'ROL INFRA MDM-ENGINEER',
  admin: 'ROL INFRA MDM-ADMIN',
  auditReader: 'ROL INFRA SEC-AUDIT-READER',
} as const;

export const DESCRIPTIONS: Record<string, string> = {
  [G.reader]:
    'Read-only access to both Azure subscriptions (Production and Non-Prod), including AKS and Defender. Standing membership for SRE engineers.',
  [G.nonProdOperator]:
    'Operate the Non-Prod subscription (Dev and Sandbox): change Azure resources, administer AKS clusters and manage Key Vault secrets. Standing membership for SRE engineers.',
  [G.prodOperator]:
    'Change and fix the Production subscription: Azure resources, AKS clusters, Key Vault secrets and Defender alerts. Eligible through PIM, 4-hour activation with a ticket.',
  [G.platformAdmin]:
    'Owner of every Azure subscription and Security Administrator in Entra ID, including granting access. Eligible through PIM, 2-hour activation with a ticket and approval. 2 members at most.',
  [G.helpdesk]:
    'Everyday device and user support: sync, reboot and lock devices in Intune (no wipe, retire, delete or reset), and manage users and passwords. Standing membership for helpdesk technicians.',
  [G.engineer]:
    'Manage Intune policies, profiles, apps and endpoint security, Entra ID devices and user MFA resets. Eligible through PIM, 8-hour activation.',
  [G.admin]:
    'Tenant-wide Intune administration, including wipe and retire, plus Entra ID device, user and authentication administration. Eligible through PIM, 2-hour activation with a ticket and approval. 2 members at most.',
  [G.auditReader]:
    'Read-only access to Entra ID, Intune, Defender and every Azure subscription for auditors. Active membership with an end date.',
};

/**
 * Entra directory role template ids, from
 * https://learn.microsoft.com/en-us/entra/identity/role-based-access-control/permissions-reference
 */
export const ENTRA = {
  'Security Reader': '5d6b6bb7-de71-4623-b4af-96380a352509',
  'Security Operator': '5f2222b1-57c3-48ba-8ad5-d4759f1fde6f',
  'Security Administrator': '194ae4cb-b126-40b2-bd5b-6091b380977d',
  'Helpdesk Administrator': '729827e3-9c14-49f7-bb1b-9608f156bbb8',
  'Authentication Administrator': 'c4e39bd9-1100-46d3-8c65-fb160da0071f',
  'Cloud Device Administrator': '7698a772-787b-4ac8-901f-60d6b08affd2',
  'Intune Administrator': '3a2c62db-5318-420d-8d74-23affee5d9d5',
  'User Administrator': 'fe930be7-5e62-47db-91af-98c3a49a38b1',
  'Global Reader': 'f2ef992c-3afb-46b9-b7cf-a126ee74c451',
} as const;

/** Intune built-in role definition ids, from the owner's tenant Graph read (DRK-2825, `Intune Role Definitions.txt`). */
export const INTUNE_BUILT_IN = {
  'Policy and Profile Manager': '0bd113fe-6be5-400c-a28f-ae5553f9c0be',
  'Application Manager': 'c1d9fcbb-cba5-40b0-bf6b-527006585f4b',
  'Endpoint Security Manager': 'c56d53a2-73d0-4502-b6bd-4a9d3dba28d5',
} as const;

/**
 * The 96 `allowedResourceActions` of the built-in Help Desk Operator role (`9e0cc482-82df-4ab2-a24c-0c23a3f52e1e`),
 * verbatim from the owner's tenant Graph read (DRK-2825, `Intune Role Definitions.txt`).
 */
export const HELP_DESK_OPERATOR_ACTIONS = [
  'Microsoft.Intune_MobileApps_Read',
  'Microsoft.Intune_MobileApps_Assign',
  'Microsoft.Intune_DeploymentPlans_Read',
  'Microsoft.Intune_ManagedApps_Read',
  'Microsoft.Intune_ManagedApps_Assign',
  'Microsoft.Intune_ManagedApps_Wipe',
  'Microsoft.Intune_ManagedDevices_Read',
  'Microsoft.Intune_ManagedDevices_Update',
  'Microsoft.Intune_ManagedDevices_SetPrimaryUser',
  'Microsoft.Intune_ManagedDevices_ViewReports',
  'Microsoft.Intune_RemoteTasks_Wipe',
  'Microsoft.Intune_RemoteTasks_TemporarilySuspendManagedHomeScreen',
  'Microsoft.Intune_RemoteTasks_RestoreManagedHomeScreen',
  'Microsoft.Intune_RemoteTasks_Retire',
  'Microsoft.Intune_RemoteTasks_RemoteLock',
  'Microsoft.Intune_RemoteTasks_ResetPasscode',
  'Microsoft.Intune_RemoteTasks_EnableLostMode',
  'Microsoft.Intune_RemoteTasks_DisableLostMode',
  'Microsoft.Intune_RemoteTasks_LocateDevice',
  'Microsoft.Intune_RemoteTasks_PlayLostModeSound',
  'Microsoft.Intune_RemoteTasks_SetDeviceName',
  'Microsoft.Intune_RemoteTasks_RebootNow',
  'Microsoft.Intune_RemoteTasks_ShutDown',
  'Microsoft.Intune_RemoteTasks_RequestRemoteAssistance',
  'Microsoft.Intune_RemoteTasks_EnableWindowsIntuneAgent',
  'Microsoft.Intune_RemoteTasks_CleanPC',
  'Microsoft.Intune_RemoteTasks_ManageSharedDeviceUsers',
  'Microsoft.Intune_RemoteTasks_SyncDevice',
  'Microsoft.Intune_RemoteTasks_WindowsDefender',
  'Microsoft.Intune_RemoteTasks_RotateBitLockerKeys',
  'Microsoft.Intune_RemoteTasks_UpdateDeviceAccount',
  'Microsoft.Intune_RemoteTasks_RevokeAppleVppLicenses',
  'Microsoft.Intune_RemoteTasks_CustomNotification',
  'Microsoft.Intune_RemoteTasks_ActivateDeviceEsim',
  'Microsoft.Intune_RemoteTasks_RemoveDeviceEsim',
  'Microsoft.Intune_RemoteTasks_InitiateMDMKeyRecovery',
  'Microsoft.Intune_RemoteTasks_InitiateDeviceAttestation',
  'Microsoft.Intune_RemoteTasks_OnDemandProactiveRemediation',
  'Microsoft.Intune_RemoteTasks_ChangeAssignments',
  'Microsoft.Intune_DeviceConfigurations_Read',
  'Microsoft.Intune_DeviceConfigurations_ViewReports',
  'Microsoft.Intune_DeviceCompliancePolices_Read',
  'Microsoft.Intune_DeviceCompliancePolices_ViewReports',
  'Microsoft.Intune_TelecomExpenses_Read',
  'Microsoft.Intune_RemoteAssistance_Read',
  'Microsoft.Intune_RemoteAssistanceApp_ViewScreen',
  'Microsoft.Intune_RemoteAssistanceApp_TakeFullControl',
  'Microsoft.Intune_RemoteAssistanceApp_Elevation',
  'Microsoft.Intune_RemoteAssistanceApp_Unattended',
  'Microsoft.Intune_Organization_Read',
  'Microsoft.Intune_EndpointProtection_Read',
  'Microsoft.Intune_EnrollmentProgramToken_Read',
  'Microsoft.Intune_AppleEnrollmentProfiles_Read',
  'Microsoft.Intune_AppleDeviceSerialNumbers_Read',
  'Microsoft.Intune_DeviceEnrollmentManagers_Read',
  'Microsoft.Intune_CorporateDeviceIdentifiers_Read',
  'Microsoft.Intune_TermsAndConditions_Read',
  'Microsoft.Intune_Roles_Read',
  'Microsoft.Intune_AndroidSync_Read',
  'Microsoft.Intune_Audit_Read',
  'Microsoft.Intune_RemoteTasks_GetFileVaultKey',
  'Microsoft.Intune_RemoteTasks_RotateFileVaultKey',
  'Microsoft.Intune_SecurityBaselines_Read',
  'Microsoft.Intune_ASRPolicy_Read',
  'Microsoft.Intune_EDRPolicy_Read',
  'Microsoft.Intune_AppControlPolicy_Read',
  'Microsoft.Intune_ShieldingExclusions_Read',
  'Microsoft.Intune_PolicySets_Read',
  'Microsoft.Intune_RemoteTasks_ConfigurationManagerAction',
  'Microsoft.Intune_RemoteTasks_DeviceLogs',
  'Microsoft.Intune_RemoteTasks_TriggerEnhancedLogCollection',
  'Microsoft.Intune_RemoteTasks_CancelEnhancedLogCollection',
  'Microsoft.Intune_AssignmentFilter_Read',
  'Microsoft.Intune_EndpointAnalytics_Read',
  'Microsoft.Intune_MicrosoftDefenderATP_Read',
  'Microsoft.Intune_MicrosoftStoreForBusiness_Read',
  'Microsoft.Intune_WindowsEnterpriseCertificate_Read',
  'Microsoft.Intune_PartnerDeviceManagement_Read',
  'Microsoft.Intune_MobileThreatDefense_Read',
  'Microsoft.Intune_CertificateConnector_Read',
  'Microsoft.Intune_DerivedCredentials_Read',
  'Microsoft.Intune_Customization_Read',
  'Microsoft.Intune_AndroidFota_Read',
  'Microsoft.Intune_CloudAttach_ResourceExplorer',
  'Microsoft.Intune_CloudAttach_ClientDetails',
  'Microsoft.Intune_CloudAttach_Timeline',
  'Microsoft.Intune_CloudAttach_Collections',
  'Microsoft.Intune_CloudAttach_Applications',
  'Microsoft.Intune_CloudAttach_ApplicationActions',
  'Microsoft.Intune_CloudAttach_CMPivot',
  'Microsoft.Intune_CloudAttach_Scripts',
  'Microsoft.Intune_CloudAttach_ScriptActions',
  'Microsoft.Intune_CloudAttach_SoftwareUpdates',
  'Microsoft.Intune_CloudAttach_EnrollNow',
  'Microsoft.Intune_ServiceNow_ViewIncidents',
  'Microsoft.Intune_AdminTasks_Read',
];

/** Remote Wipe, remote Retire, Clean PC and managed app Wipe: Help Desk Operator holds them, the custom role must not. */
export const EXCLUDED_ACTIONS = [
  'Microsoft.Intune_RemoteTasks_Wipe',
  'Microsoft.Intune_RemoteTasks_Retire',
  'Microsoft.Intune_RemoteTasks_CleanPC',
  'Microsoft.Intune_ManagedApps_Wipe',
];

/** Subscription "contoso-nonprod" (not production) and "contoso-prod" (production). */
export const NONPROD = { id: '11111111-1111-1111-1111-111111111111', isPrd: false };
export const PROD = { id: '22222222-2222-2222-2222-222222222222', isPrd: true };
export const scopeOf = (sub: { id: string }) => `/subscriptions/${sub.id}`;

/** People and groups the scenarios name. */
export const LINH = 'linh-oid';
export const QUAN = 'quan-oid';
export const MINH = 'minh-oid';
export const TUAN = 'tuan-oid';
export const LAN = 'lan-oid';
export const STAFF_SG = 'staff-sg-oid';
export const MANAGED_ALL = 'managed-all-oid';

export const sreArgs = (args: object = {}) => ({ subscriptions: [NONPROD, PROD], ...args });
export const mdmArgs = (args: object = {}) => ({
  supportScopeGroups: [STAFF_SG],
  managedScopeGroups: [MANAGED_ALL],
  ...args,
});
export const infraArgs = (args: object = {}) => ({ sre: sreArgs(), mdm: mdmArgs(), ...args });

export type Deploy = { pulumi: typeof import('@pulumi/pulumi'); result: any; captured: Captured[]; error?: Error };

const DIRECTORY_OBJECT = 'azuread:index/getDirectoryObject:getDirectoryObject';

/**
 * Loads `src/azAd` fresh under stack "dev", runs `build` with it and lets every child registration land.
 * The directory lookup reports each object id's kind from `kinds`, a user by default.
 * `state` is the extra mock state of each resource (a group's objectId by default).
 * Returns the error a constructor threw, if any.
 */
export async function deployWith(
  build: (azAd: any) => any,
  kinds: Record<string, string> = {},
  state: (args: { type: string; name: string }) => object = groupOidState,
): Promise<Deploy> {
  const { pulumi, azAd, captured } = withStack(
    'dev',
    (p) => ({ pulumi: p, azAd: require('../../src/azAd') }),
    state,
    (args) =>
      args.token === DIRECTORY_OBJECT
        ? { ...args.inputs, type: kinds[args.inputs.objectId as string] ?? 'User' }
        : undefined,
  );
  let result: any;
  let error: Error | undefined;
  try {
    result = build(azAd);
  } catch (e) {
    error = e as Error;
  }
  // Children registered inside `apply` land over several turns: drain until nothing new arrives.
  let seen = -1;
  while (seen !== captured.length) {
    seen = captured.length;
    await drain();
  }
  return { pulumi, result, captured, error };
}

/** Deploys one roles component (`AzSRERoles`, `MDMRoles` or `InfraRoles`); fails the test if it throws. */
export async function deploy(component: 'AzSRERoles' | 'MDMRoles' | 'InfraRoles', args: object) {
  const d = await deployWith((azAd) => new azAd[component](`roles-${component.toLowerCase()}`, args));
  if (d.error) throw d.error;
  return d;
}

/** Deploys one roles component and returns the error that refused it; fails the test if none. */
export async function deployRefused(component: 'AzSRERoles' | 'MDMRoles' | 'InfraRoles', args: object) {
  const d = await deployWith((azAd) => new azAd[component](`roles-${component.toLowerCase()}`, args));
  if (!d.error) throw new Error(`expected ${component} to be refused, but it deployed`);
  return { error: d.error, captured: d.captured };
}

/** The one group with this display name, and its objectId; fails the test on zero or several. */
export function groupOf(captured: Captured[], displayName: string) {
  const found = ofType(captured, GROUP).filter((c) => c.inputs.displayName === displayName);
  expect(found).toHaveLength(1);
  return { inputs: found[0].inputs, oid: `${found[0].name}_oid` };
}

/** Sorted Entra role template ids assigned to `oid`; fails the test if one is not at directory scope. */
export function entraRolesOf(captured: Captured[], oid: string) {
  const assignments = ofType(captured, DIRECTORY_ROLE).filter((c) => c.inputs.principalObjectId === oid);
  assignments.forEach((a) => expect(a.inputs.directoryScopeId).toBe('/'));
  return assignments.map((a) => a.inputs.roleId as string).sort();
}

/** Sorted template ids of these Entra role names. */
export const entraIds = (...names: (keyof typeof ENTRA)[]) => names.map((n) => ENTRA[n]).sort();

/** Sorted Azure role names granted to `oid` (on `scope` when given), by any path: the package's or a raw assignment. */
export function azureRolesOf(captured: Captured[], oid: string, scope?: string) {
  const raw = ofType(captured, AZURE_ASSIGNMENT).filter(
    (c) => c.inputs.principalId === oid && (scope === undefined || c.inputs.scope === scope),
  );
  const named = rolesGranted(captured, oid, scope);
  // every raw assignment comes from a named one; a raw one without it would bypass the role-name check
  expect(raw).toHaveLength(named.length);
  return named;
}

/** Member object ids added to the group `oid` by `GroupMember` resources. */
export const membersOf = (captured: Captured[], oid: string) =>
  ofType(captured, MEMBER)
    .filter((c) => c.inputs.groupObjectId === oid)
    .map((c) => c.inputs.memberObjectId as string)
    .sort();

/** Group ids that a `GroupMember` makes `oid` a member of. */
export const memberOfGroups = (captured: Captured[], oid: string) =>
  ofType(captured, MEMBER)
    .filter((c) => c.inputs.memberObjectId === oid)
    .map((c) => c.inputs.groupObjectId as string);

/** The PIM policies on the group `oid`. */
export const pimPoliciesOf = (captured: Captured[], oid: string) =>
  ofType(captured, PIM_POLICY)
    .filter((c) => c.inputs.groupId === oid)
    .map((c) => c.inputs);

/** The one PIM policy of `roleId` on the group `oid`; fails the test on zero or several. */
export function pimPolicyOf(captured: Captured[], oid: string, roleId: 'member' | 'owner') {
  const found = pimPoliciesOf(captured, oid).filter((p) => p.roleId === roleId);
  expect(found).toHaveLength(1);
  return found[0];
}

/** The PIM eligibility schedules on the group `oid`. */
export const eligibilitiesOf = (captured: Captured[], oid: string) =>
  ofType(captured, PIM_ELIGIBILITY)
    .filter((c) => c.inputs.groupId === oid)
    .map((c) => c.inputs);

/** Intune role definitions (dynamic resources that carry `allowedResourceActions`). */
export const intuneDefinitionsOf = (captured: Captured[]) =>
  ofType(captured, DYNAMIC).filter((c) => c.inputs.allowedResourceActions !== undefined);

/** Intune role assignments (dynamic resources that carry `roleDefinitionId`). */
export const intuneAssignmentsOf = (captured: Captured[]) =>
  ofType(captured, DYNAMIC).filter((c) => c.inputs.roleDefinitionId !== undefined);

/** The one Intune role definition with this display name, and its id; fails the test on zero or several. */
export function intuneDefinitionOf(captured: Captured[], displayName: string) {
  const found = intuneDefinitionsOf(captured).filter((c) => c.inputs.displayName === displayName);
  expect(found).toHaveLength(1);
  return { inputs: found[0].inputs, id: `${found[0].name}_id` };
}

/** The one Intune role assignment of this role definition id; fails the test on zero or several. */
export function intuneAssignmentOf(captured: Captured[], roleDefinitionId: string) {
  const found = intuneAssignmentsOf(captured).filter((c) => c.inputs.roleDefinitionId === roleDefinitionId);
  expect(found).toHaveLength(1);
  return found[0].inputs;
}

/** The group `displayName` is a role-assignable, non-mail security group with the guide's description. */
export function expectFixedGroup(captured: Captured[], displayName: string) {
  expect(groupOf(captured, displayName).inputs).toEqual(
    expect.objectContaining({
      displayName,
      securityEnabled: true,
      assignableToRole: true,
      mailEnabled: false,
      description: DESCRIPTIONS[displayName],
    }),
  );
}

/** `principalId` is a permanent eligible member of `displayName` through PIM, and no active member of it. */
export function expectEligibleOnly(captured: Captured[], displayName: string, principalId: string) {
  const { oid } = groupOf(captured, displayName);
  const eligible = eligibilitiesOf(captured, oid);
  expect(eligible).toHaveLength(1);
  expect(eligible[0]).toEqual(
    expect.objectContaining({ principalId, assignmentType: 'member', permanentAssignment: true }),
  );
  expect(eligible[0].expirationDate).toBeUndefined();
  expect(eligible[0].duration).toBeUndefined();
  expect(membersOf(captured, oid)).toEqual([]);
}

/* ---- DRK-2845: AzRole with PIM, and the infra roles components built on it ---- */

/** `AzRole` "Ops" under stack "dev". */
export const OPS = 'ROL DEV OPS';
export const SRE_LEADS = 'sre-leads-oid';
export const CI_RUNNER = 'ci-runner';

/** Deploys `AzRole` "Ops" with `args`; fails the test if it throws. `kinds` as in {@link deployWith}. */
export async function deployRole(args: object, kinds: Record<string, string> = {}) {
  const d = await deployWith((azAd) => new azAd.AzRole('Ops', args), kinds);
  if (d.error) throw d.error;
  return d;
}

/** Deploys `AzRole` "Ops" with `args` and returns the error that refused it; fails the test if none. */
export async function deployRoleRefused(args: object) {
  const d = await deployWith((azAd) => new azAd.AzRole('Ops', args));
  if (!d.error) throw new Error('expected AzRole "Ops" to be refused, but it deployed');
  return { error: d.error, captured: d.captured };
}

/** The refusal names the group and the PIM role: its message opens with `<group> <role>: `. */
export function expectRefusal(error: Error, displayName: string, role: 'member' | 'owner') {
  const prefix = `${displayName} ${role}: `;
  expect(error.message.slice(0, prefix.length)).toBe(prefix);
}

/** Every PIM email category (activation, eligible and active assignment), each to admins, approvers and assignees. */
const allEmailsToDefaultRecipients = () => {
  const emails = { defaultRecipients: true, notificationLevel: 'All' };
  const toAll = { adminNotifications: emails, approverNotifications: emails, assigneeNotifications: emails };
  return { activeAssignments: toAll, eligibleActivations: toAll, eligibleAssignments: toAll };
};

/** Spec DRK-2845 §3 defaults of one role's PIM policy. */
export const DEFAULT_POLICY = {
  activationRules: {
    maximumDuration: 'PT12H',
    requireMultifactorAuthentication: true,
    requireJustification: true,
    requireTicketInfo: true,
    requireApproval: false,
  },
  eligibleAssignmentRules: { expirationRequired: true, expireAfter: 'P180D' },
  activeAssignmentRules: {
    expirationRequired: true,
    expireAfter: 'P180D',
    requireMultifactorAuthentication: true,
    requireJustification: true,
  },
  notificationRules: allEmailsToDefaultRecipients(),
};

/** The 4 infra groups with PIM, each with the component that creates it and its own arguments' key. */
export const PIM_GROUPS = [
  { group: G.prodOperator, component: 'sre', key: 'prodOperator' },
  { group: G.platformAdmin, component: 'sre', key: 'platformAdmin' },
  { group: G.engineer, component: 'mdm', key: 'engineer' },
  { group: G.admin, component: 'mdm', key: 'admin' },
] as const;

/**
 * Resolves the PIM approver `type` of `objectId`, a directory object of `kind`, for the group `displayName`;
 * rejects with the refusal for any kind but a user or a group. A refused registration only surfaces as an
 * unhandled rejection, which jest cannot observe, so the refusal is read from this lookup.
 */
export async function approverTypeOf(displayName: string, objectId: string, kind: string) {
  const { pulumi, pim } = withStack(
    'dev',
    (p) => ({ pulumi: p, pim: require('../../src/azAd/helpers/pim') }),
    undefined,
    (call) => (call.token === DIRECTORY_OBJECT ? { ...call.inputs, type: kind } : undefined),
  );
  const parent = new pulumi.ComponentResource('test:index:Parent', 'parent');
  const type = pim.approverType(displayName, objectId, parent);
  // an Output rejects 3 more internal promises; handle them the way the SDK's own `recover` does
  [type.isKnown, type.isSecret, type.allResources()].forEach((p: Promise<unknown>) => p.catch(() => undefined));
  return type.promise();
}

/* ---- DRK-2967: MDM roles without scope groups ---- */

/** The custom Intune role of the helpdesk assignment. */
export const HELP_DESK_ROLE = 'custom-mdm-help-desk-operator';
/** The scope groups the DRK-2967 scenarios name: "SG All Staff" and "SG Intune Devices". */
export const SG_ALL_STAFF = 'sg-all-staff-oid';
export const SG_INTUNE_DEVICES = 'sg-intune-devices-oid';
export type ScopeField = 'supportScopeGroups' | 'managedScopeGroups';

/** The helpdesk assignment and the 3 built-in role assignments of `ROL INFRA MDM-ENGINEER`; fails on any other count. */
export function mdmAssignmentsOf(captured: Captured[]) {
  expect(intuneAssignmentsOf(captured)).toHaveLength(4);
  return {
    helpdesk: intuneAssignmentOf(captured, intuneDefinitionOf(captured, HELP_DESK_ROLE).id),
    builtIn: Object.values(INTUNE_BUILT_IN).map((id) => intuneAssignmentOf(captured, id)),
  };
}

/** The assignment covers all devices and all licensed users: the tenant-wide scope type and no scope group list. */
export function expectTenantWide(assignment: any) {
  expect(assignment.scopeType).toBe('allDevicesAndLicensedUsers');
  expect(assignment).not.toHaveProperty('resourceScopes');
}

/** The assignment covers exactly `groups`, with today's inputs: the scope group list and no scope type. */
export function expectScopedTo(assignment: any, groups: string[]) {
  expect(assignment.resourceScopes).toEqual(groups);
  expect(assignment).not.toHaveProperty('scopeType');
}

/** The refusal names the scope group field `field` and not the other one, and says how to go tenant-wide. */
export function expectScopeRefusal(error: Error | undefined, field: ScopeField) {
  expect(error).toBeInstanceOf(Error);
  const other: ScopeField = field === 'supportScopeGroups' ? 'managedScopeGroups' : 'supportScopeGroups';
  expect(error!.message).toMatch(new RegExp(`\\b${field}\\b`));
  expect(error!.message).not.toContain(other);
  expect(error!.message).toContain('leave it out for all devices and all licensed users');
}

/** No Entra group, member, role assignment, PIM setting or Intune resource reached the engine. */
export const expectNoChildResource = (captured: Captured[]) =>
  expect(captured.filter((c) => c.type.startsWith('azuread:') || c.type.startsWith('pulumi-nodejs:'))).toEqual([]);

/* ---- DRK-3005: the opt-in infrastructure-as-code developer group and its custom key-read role ---- */

export const ROLE_DEFINITION = 'azure-native:authorization:RoleDefinition';
/** How {@link azureRolesWithKeyReadOf} names an assignment of the custom key-read role. */
export const KEY_READ_ROLE = 'custom key-read role';

/** The one custom role definition registered, and its id; fails the test on zero or several. */
export function keyReadRoleOf(captured: Captured[]) {
  const found = ofType(captured, ROLE_DEFINITION);
  expect(found).toHaveLength(1);
  return { inputs: found[0].inputs, id: `${found[0].name}_id` };
}

/**
 * Sorted Azure role names granted to `oid` (on `scope` when given): the package's named roles, plus
 * {@link KEY_READ_ROLE} for each raw assignment of a registered custom role definition. Fails the test on a raw
 * assignment that is neither, so no role bypasses the check.
 */
export function azureRolesWithKeyReadOf(captured: Captured[], oid: string, scope?: string) {
  const customIds = ofType(captured, ROLE_DEFINITION).map((c) => `${c.name}_id`);
  const raw = ofType(captured, AZURE_ASSIGNMENT).filter(
    (c) => c.inputs.principalId === oid && (scope === undefined || c.inputs.scope === scope),
  );
  const custom = raw.filter((c) => customIds.includes(c.inputs.roleDefinitionId)).map(() => KEY_READ_ROLE);
  const named = rolesGranted(captured, oid, scope);
  expect(raw).toHaveLength(named.length + custom.length);
  return [...named, ...custom].sort();
}
