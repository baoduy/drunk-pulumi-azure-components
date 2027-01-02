import * as path from 'node:path';

/**
 * DRK-3159 harness (test infrastructure only): the invokes `azureEnv` makes when it is not in unit-test mode —
 * the Azure client config naming the identity running `pulumi up`, and the Entra ID service-principal lookup.
 */

export const GET_CLIENT_CONFIG = 'azure-native:authorization:getClientConfig';
export const GET_SERVICE_PRINCIPALS = 'azuread:index/getServicePrincipals:getServicePrincipals';

export type Invoke = { token: string; inputs: any };

const STACK_ENV = path.resolve(__dirname, '../../src/helpers/stackEnv');

/**
 * Answers `withStack`'s `extraCall`: the client config names `deployer` as the identity running `pulumi up`; the
 * service-principal lookup finds only the requested object ids listed in `servicePrincipals` (an empty list for a
 * user), or throws `lookupError` when given. Every invoke is recorded into `invokes`.
 */
export function entraIdCalls(
  deployer: string,
  servicePrincipals: string[],
  invokes: Invoke[],
  lookupError?: Error,
): (args: Invoke) => object | undefined {
  return ({ token, inputs }) => {
    invokes.push({ token, inputs });
    if (token === GET_CLIENT_CONFIG)
      return {
        clientId: 'client-sandbox',
        objectId: deployer,
        subscriptionId: 'sub-sandbox',
        tenantId: 'tenant-sandbox',
      };
    if (token !== GET_SERVICE_PRINCIPALS) return undefined;
    // Pulumi rethrows a failed invoke as `new Error(err.details)`: the gRPC error field carries the message.
    if (lookupError) throw Object.assign(new Error(lookupError.message), { details: lookupError.message });
    const found = (inputs.objectIds ?? []).filter((id: string) => servicePrincipals.includes(id));
    return { ...inputs, servicePrincipals: found.map((objectId: string) => ({ objectId, displayName: objectId })) };
  };
}

/** The Entra ID (azuread) invokes among `invokes`. */
export const entraIdInvokes = (invokes: Invoke[]) => invokes.filter((i) => i.token.startsWith('azuread:'));

/**
 * Call inside a `withStack` loader, before requiring `azureEnv`: `false` makes `azureEnv` take the path of a real
 * `pulumi up` (client config and Entra ID invokes), `true` the jest shortcut. Always pass it: a `jest.doMock` outlives
 * `jest.resetModules`, so the previous case's value would otherwise stay in force.
 */
export const setIsTesting = (isTesting: boolean) =>
  jest.doMock(STACK_ENV, () => ({ ...jest.requireActual(STACK_ENV), isTesting }));
