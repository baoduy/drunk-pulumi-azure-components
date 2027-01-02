import * as pulumi from '@pulumi/pulumi';

/**
 * List of resource types that should be excluded from automatic tagging.
 * These are typically identity/auth related resources or external provider resources
 * that don't support or need tagging.
 */
const ignoredTags = [
  'Group',
  'GroupMember',
  'Application',
  'AppRegistration',
  'ApplicationPassword',
  'ServicePrincipal',
  'ServicePrincipalPassword',
  'RoleAssignment',
  'kubernetes',
  'cloudflare',
  'providers',
  'dynamic:Resource',
  'StackReference',
];

/**
 * Registers a stack transformation that automatically applies tags to resources.
 *
 * This function creates a Pulumi stack transformation that adds specified tags to
 * supported Azure resources. It excludes certain resource types defined in the
 * ignoredTags list and handles resource groups differently. Component resources are never
 * tagged: they have no Azure tags, and their props are the caller's args object.
 *
 * @param autoTags - An object containing key-value pairs of tags to be applied
 * @returns void - The function registers a stack transformation with Pulumi runtime
 */
export const registerAutoTags = (autoTags: Record<string, string>) =>
  pulumi.runtime.registerStackTransformation((resource) => {
    // `ComponentResource.isInstance` reads a marker set only after transformations run, so check the prototype.
    // shortcut: a component built on another loaded copy of @pulumi/pulumi is not detected; walk the prototype chain if that ever ships.
    if (resource.resource instanceof pulumi.ComponentResource) return undefined;

    //Check and ignore tag
    if (
      !resource.type.toLowerCase().includes('resourcegroup') &&
      ignoredTags.find((t) => resource.type.toLowerCase().includes(t.toLowerCase()))
    )
      return { props: resource.props, opts: resource.opts };

    //console.log("Applying auto tags to resource:", resource.type);
    //Apply default tag
    resource.props['tags'] = { ...resource.props['tags'], ...autoTags };
    return { props: resource.props, opts: resource.opts };
  });
