# ApimApi

Creates one API in an existing API Management service, with its operations, and adds an API policy built in code, Application Insights diagnostics, a product link and OpenAPI import from a URL or a local file.

```typescript
import { ApimApi } from '@drunk-pulumi/azure-components/apim/ApimApi';
```

> **Status:** stable
> **Also created by:** [ApimApiSet](ApimApiSet.md) `apis` (and so [ApimProduct](ApimProduct.md) `apiSets` and [Apim](Apim.md) `products`)

## 🚀 Quick start

The smallest set of inputs that deploys in a dev stack: one API with one operation, on a service you already have.

```typescript
import { ApimApi } from '@drunk-pulumi/azure-components/apim/ApimApi';

const api = new ApimApi('orders', {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  serviceName: apim.resourceName,          // an Apim component, or the name of any APIM service
  apiVersion: 'v1',
  path: 'orders',
  serviceUrl: 'https://orders.example.com', // the backend is called on https://orders.example.com/v1
  operations: [{ name: 'items', method: 'GET', urlTemplate: '/items' }],
});

export const outputs = api.getOutputs();
```

## 🏭 Production example

`ApimApi` has no prd check. This example adds what a production API usually carries.

```typescript
new ApimApi('orders', {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  serviceName: apim.resourceName,
  apiVersion: 'v1',
  path: 'orders',
  serviceUrl: 'https://orders.example.com',
  productId: 'public',      // links the API to an existing product
  enableDiagnostic: true,   // needs the App Insights logger Apim creates from `logs.appInsight`
  openSpecUrl: ['https://orders.example.com/swagger/v1/swagger.json', './specs/orders.json'],
  policyBuilder: (p) => p.setRateLimit({ calls: 100, inSecond: 60 }).setCors({ origins: ['https://app.example.com'] }),
  operations: [{ name: 'items', method: 'GET', urlTemplate: '/items', policyBuilder: (p) => p.setCacheOptions('300') }],
});
```

## 🧩 Through AppResources / ResourceBuilder

Neither creates an API directly. Give the API to an [ApimApiSet](ApimApiSet.md) (`apis`), which passes `rsGroup`, `serviceName`, `productId`, `subscriptionRequired` and `enableDiagnostic` down and puts the API in its version set:

```typescript
new ApimApiSet('orders', {
  rsGroup: { resourceGroupName: 'rg', location: 'eastus' },
  serviceName: apim.resourceName,
  apis: [{ name: 'orders-v1', apiVersion: 'v1', path: 'orders', serviceUrl: 'https://orders.example.com' }],
});
```

## ⚙️ Inputs

Only the inputs this component adds or changes. Shared inputs (`rsGroup`) are on the [Common inputs](../types.md) page; `groupRoles` and `vaultInfo` are accepted but not used. Every other `ApiArgs` input of `@pulumi/azure-native` (`path`, `serviceName`, `subscriptionRequired`, `subscriptionKeyParameterNames`, `apiVersionSetId`, `apiType`…) is passed to the API as is.

| Input | Type | Default | What it does |
|---|---|---|---|
| `serviceName` | `Input<string>` | required | The API Management service the API belongs to. |
| `apiVersion` | `string` | `'v1'` when empty | Added to `serviceUrl` and used in the version description. |
| `apiId` | `Input<string>` | the component name | Also used by the policy, diagnostic, product link and operations. |
| `apiRevision` | `string` | `'1'` | |
| `displayName` / `description` | `Input<string>` | the component name | |
| `serviceUrl` | `Input<string>` | `https://<Pulumi organization>.com` | The backend URL; the API always uses `<serviceUrl>/<apiVersion>`. |
| `protocols` | `Protocol[]` | `['https']` | |
| `openSpecUrl` | `string[]` | — | OpenAPI JSON specs to import, tried in order; the first that loads wins. Each entry is an `http(s)://` URL or a local file path. `/<apiVersion>` is removed from every path in the spec before import. |
| `policyBuilder` | `(p: ApimPolicyBuilder) => ApimPolicyBuilder` | — | Builds the API policy (see Policy builder below). |
| `enableDiagnostic` | `boolean` | — | Logs the API to the logger `<serviceName>-appInsight`: 100% fixed sampling, errors always logged, W3C correlation, client IP. |
| `productId` | `Input<string>` | — | Links the API to this product. |
| `operations` | array, below | — | One operation per entry. |
| `soapApiType` | `SoapApiType` | — | |

Each `operations` entry takes the `ApiOperationArgs` of `@pulumi/azure-native` (`urlTemplate` is required by the type) plus:

| Input | Type | Default | What it does |
|---|---|---|---|
| `name` | `string` | required | `/` is removed from it to make the operation id. |
| `method` | `'GET' \| 'POST' \| 'PUT' \| 'DELETE' \| 'PATCH' \| 'HEAD' \| 'OPTIONS' \| 'TRACE'` | required | |
| `operationId` | `Input<string>` | `name` without `/` | |
| `displayName` / `description` | `Input<string>` | `name` | |
| `request` | `RequestContractArgs` | a JSON request with no headers or query parameters | |
| `responses` | `ResponseContractArgs[]` | one `200` JSON response, "successful operation" | |
| `policyBuilder` | `(p: ApimPolicyBuilder) => ApimPolicyBuilder` | — | Builds the operation's own policy. |

### Policy builder

`policyBuilder` receives a new `ApimPolicyBuilder` (exported from `@drunk-pulumi/azure-components/apim`); chain its methods and return it. The component calls `build()` and saves the XML as the policy. [ApimProduct](ApimProduct.md) uses the same builder.

```typescript
import { ApimPolicyBuilder } from '@drunk-pulumi/azure-components/apim';

const xml = new ApimPolicyBuilder()
  .setBaseUrl('https://backend.example.com')
  .setWhitelistIPs(['10.0.0.0/24', '20.1.2.3'])
  .authIdentity({ resource: 'api://backend', variableName: 'token', setHeaderKey: 'Authorization' })
  .build();
```

Every built policy has these, whatever you chain:

- **Backend:** `<forward-request timeout="120" follow-redirects="true" buffer-request-body="true" fail-on-error-status-code="true"/>`, or `<base />` after `mockResponse`.
- **Outbound headers:** `Strict-Transport-Security`, `X-XSS-Protection`, `Content-Security-Policy: default-src 'self' data:`, `X-Frame-Options: Deny`, `X-Content-Type-Options: nosniff`, `Expect-Ct` and `Cache-Control: none` are set; `X-Powered-By` and `X-AspNet-Version` are removed.

| Method | Adds |
|---|---|
| `setBaseUrl(url)` / `setBaseUrlIf(cond, url)` | `set-backend-service base-url` |
| `rewriteUri(template)` | `rewrite-uri` |
| `setRequestHeader({ name, value?, type })` / `setResponseHeaders(…)` | `set-header` inbound / outbound; `type` is `override`, `append`, `skip` or `delete` |
| `setClientIpHeader(headerKey)` | a request header holding the caller's IP |
| `checkHeader({ name, values? })` | `check-header`; a missing header returns 401 |
| `authBasic({ userName, password })` | `authentication-basic` |
| `authCert({ thumbprint })` or `authCert({ certId, password? })` | `authentication-certificate` |
| `authIdentity({ resource, clientId?, variableName, ignoreError?, setHeaderKey? })` | `authentication-managed-identity`; with `setHeaderKey`, also sends the token as `Bearer` in that header |
| `verifyClientCert({ issuer?, subject?, thumbprint?, verifyCert? })` | a client-certificate check, added as the last inbound rule |
| `setWhitelistIPs(ips)` | `ip-filter action="allow"`; a CIDR becomes an address range |
| `setRateLimit({ calls?, inSecond?, successConditionOnly? })` | `rate-limit-by-key` per caller IP, default 10 calls per 10 s; `successConditionOnly` counts only 2xx responses |
| `setCacheOptions(duration?)` | `cache-lookup` inbound and `cache-store` outbound, default 60 s |
| `setCors({ origins })` | `cors` with credentials, any method and header, for the given origins only; none when the list is empty |
| `mockResponse({ code?, contentType? })` | `mock-response`, default 200 `application/json`; the request is not forwarded |
| `forwardToBus({ serviceBusName, topicOrQueueName, authClientId?, brokerProperties? })` / `forwardToBusIf(cond, …)` | sends the request to a Service Bus queue or topic with the service's managed identity; each broker property becomes a header |
| `replacesResponse({ from, to })` | `find-and-replace` on the response |
| `setResponseBody(...items)` | a `choose` block that sets status and body per condition or status code |

## 📤 Outputs

| Property | Type | Notes |
|---|---|---|
| `id` | `Output<string>` | Azure resource id |
| `resourceName` | `Output<string>` | |
| `resourceGroupName` | `Output<string>` | |

## 🧱 What it creates

| Resource | Azure type | Created when |
|---|---|---|
| `<name>` | `apimanagement:Api` (current revision, 20 min create/update timeout) | always |
| `<name>-policy` | `apimanagement:ApiPolicy` | `policyBuilder` is set |
| `apim-<name>-apiDiagnostic` | `apimanagement:ApiDiagnostic` | `enableDiagnostic: true` |
| `<name>` | `apimanagement:ProductApi` | `productId` is set |
| `<name>-ops-<operation>-<method>` | `apimanagement:ApiOperation` | one per `operations` entry |
| `<name>-ops-<operation>-<method>` | `apimanagement:ApiOperationPolicy` | that operation has a `policyBuilder` |

## 🌍 dev vs prd

| Check | dev / sandbox | prd |
|---|---|---|
| Any check | none | none — `ApimApi` behaves the same on every stack |

## 🔐 Security and access

- **Identity:** none of its own. `authIdentity` and `forwardToBus` policies use the APIM service's managed identity.
- **Encryption:** not applicable.
- **Secrets written to the vault:** none. Values you pass to `authBasic` or `authCert` end up in plain text in the policy XML.

**Role map:** None — this component grants no roles.

## ⚠️ Gotchas and limits

- `apiRevisionDescription` holds the date of the run, so the API shows a change on every day you deploy.
- When no `openSpecUrl` entry loads, the run logs `APIM-openApi: Not able to load spec from any of: …` and imports an empty value instead of failing.
- `enableDiagnostic` points at the logger `<serviceName>-appInsight`. Only [Apim](Apim.md) with `logs.appInsight` creates it; with another service, create that logger yourself first.
- `serviceUrl` always gets `/<apiVersion>` added, so do not put the version in it.
- Operation policies are not children of the component and have no `deletedWith`.

## 🔗 Reference

- Source: `src/apim/ApimApi.ts`, `src/apim/ApimPolicyBuilder.ts`, `src/apim/openApiHelper.ts`
- Related: [ApimApiSet](ApimApiSet.md), [ApimProduct](ApimProduct.md), [Apim](Apim.md)
- All groups and roles: [Access and permissions reference](../access-and-permissions.md)
