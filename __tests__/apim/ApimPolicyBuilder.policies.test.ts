import * as pulumi from '@pulumi/pulumi';
import { ApimPolicyBuilder } from '../../src/apim/ApimPolicyBuilder';

/**
 * DRK-3120: the policy element each `ApimPolicyBuilder` method adds, pinned as full element text. Covers the class
 * the SonarCloud cleanup touched (`readonly` policy lists, `_clientCertVerification` type).
 */

const policyOf = (builder: ApimPolicyBuilder) => new Promise<string>((r) => pulumi.output(builder.build()).apply(r));

const FORWARD =
  '<forward-request timeout="120" follow-redirects="true" buffer-request-body="true" fail-on-error-status-code="true"/>';

describe('ApimPolicyBuilder — the element each method adds', () => {
  test('setBaseUrlIf adds the backend only when its condition is true', async () => {
    const on = await policyOf(new ApimPolicyBuilder().setBaseUrlIf(true, 'https://on.example.com'));
    const off = await policyOf(new ApimPolicyBuilder().setBaseUrlIf(false, 'https://off.example.com'));

    expect(on).toContain('<set-backend-service base-url="https://on.example.com" />');
    expect(off).not.toContain('<set-backend-service');
  });

  test('setRequestHeader adds a request header with its value, or without one', async () => {
    const policy = await policyOf(
      new ApimPolicyBuilder()
        .setRequestHeader({ name: 'x-env', type: 'override', value: 'dev' })
        .setRequestHeader({ name: 'x-old', type: 'delete' }),
    );

    expect(policy).toContain('\t<set-header name="x-env" exists-action="override"> <value>dev</value></set-header>');
    expect(policy).toContain('\t<set-header name="x-old" exists-action="delete"></set-header>');
  });

  test('setResponseHeaders adds the header to the outbound section', async () => {
    const policy = await policyOf(
      new ApimPolicyBuilder().setResponseHeaders({ name: 'x-out', type: 'append', value: '1' }),
    );
    const outbound = policy.slice(policy.indexOf('<outbound>'));

    expect(outbound).toContain('\t<set-header name="x-out" exists-action="append"> <value>1</value></set-header>');
  });

  test('authBasic adds basic authentication', async () => {
    const policy = await policyOf(new ApimPolicyBuilder().authBasic({ userName: 'svc', password: 'pwd' }));

    expect(policy).toContain('<authentication-basic username="svc" password="pwd" />');
  });

  test('authCert adds certificate authentication by thumbprint or by certificate id', async () => {
    const byThumbprint = await policyOf(new ApimPolicyBuilder().authCert({ thumbprint: 'AB12' }));
    const byId = await policyOf(new ApimPolicyBuilder().authCert({ certId: 'cert-1', password: 'pfx' }));

    expect(byThumbprint).toContain('<authentication-certificate thumbprint="AB12" />');
    expect(byId).toContain('<authentication-certificate certificate-id="cert-1" password="pfx" />');
  });

  test('authIdentity without a client id adds the system identity and no header', async () => {
    const policy = await policyOf(
      new ApimPolicyBuilder().authIdentity({
        resource: 'https://vault.azure.net',
        variableName: 'tk',
        ignoreError: true,
      }),
    );

    expect(policy).toContain(
      '\t<authentication-managed-identity resource="https://vault.azure.net" output-token-variable-name="tk" ignore-error="true"/>',
    );
    expect(policy).not.toContain('Bearer');
  });

  test('checkHeader adds a header check with its allowed values, or with none', async () => {
    const withValues = await policyOf(new ApimPolicyBuilder().checkHeader({ name: 'x-key', values: ['a', 'b'] }));
    const without = await policyOf(new ApimPolicyBuilder().checkHeader({ name: 'x-any' }));

    expect(withValues).toContain(
      '\t<check-header name="x-key" failed-check-httpcode="401" failed-check-error-message="The header x-key is not found" ignore-case="true">\n    <value>a</value>\n<value>b</value>\n\t</check-header>',
    );
    expect(without).toContain(
      '\t<check-header name="x-any" failed-check-httpcode="401" failed-check-error-message="The header x-any is not found" ignore-case="true">\n    \n\t</check-header>',
    );
  });

  test('mockResponse adds a 200 JSON mock and stops forwarding to the backend', async () => {
    const policy = await policyOf(new ApimPolicyBuilder().mockResponse({}));

    expect(policy).toContain('<mock-response status-code="200" content-type="application/json" />');
    expect(policy).toContain('<backend>\n      <base />\n  </backend>');
    expect(policy).not.toContain(FORWARD);
  });

  test('mockResponse keeps the given status code and content type', async () => {
    const policy = await policyOf(new ApimPolicyBuilder().mockResponse({ code: 201, contentType: 'text/plain' }));

    expect(policy).toContain('<mock-response status-code="201" content-type="text/plain" />');
  });

  test('without a mock the request is forwarded to the backend', async () => {
    const policy = await policyOf(new ApimPolicyBuilder());

    expect(policy).toContain(`<backend>\n      ${FORWARD}\n  </backend>`);
  });

  test('setRateLimit defaults to 10 calls per 10 seconds, counted on every response', async () => {
    const policy = await policyOf(new ApimPolicyBuilder().setRateLimit({}));

    expect(policy).toContain(
      '<rate-limit-by-key calls="10" renewal-period="10" counter-key="@(context.Request.IpAddress)" />',
    );
  });

  test('setRateLimit with successConditionOnly counts only 2xx responses', async () => {
    const policy = await policyOf(
      new ApimPolicyBuilder().setRateLimit({ calls: 5, inSecond: 60, successConditionOnly: true }),
    );

    expect(policy).toContain(
      '<rate-limit-by-key calls="5" renewal-period="60" counter-key="@(context.Request.IpAddress)" increment-condition="@(context.Response.StatusCode &gt;= 200 &amp;&amp; context.Response.StatusCode &lt; 300)" />',
    );
  });

  test('setCacheOptions adds the cache lookup and a 60-second cache store by default', async () => {
    const policy = await policyOf(new ApimPolicyBuilder().setCacheOptions());

    expect(policy).toContain('<cache-lookup vary-by-developer="false" ');
    expect(policy).toContain('downstream-caching-type="public" />');
    expect(policy).toContain('<cache-store duration="60" />');
  });

  test('setClientIpHeader sets the given header to the client IP', async () => {
    const policy = await policyOf(new ApimPolicyBuilder().setClientIpHeader('x-client-ip'));

    expect(policy).toContain(
      '\t<set-header name="x-client-ip" exists-action="override"> <value>@(context.Request.IpAddress)</value></set-header>',
    );
  });

  test('setWhitelistIPs allows a single address and the usable range of a CIDR block', async () => {
    const policy = await policyOf(new ApimPolicyBuilder().setWhitelistIPs(['1.2.3.4', '10.0.0.0/24']));

    expect(policy).toContain(
      '\t<ip-filter action="allow">\r\n<address>1.2.3.4</address>\r\n<address-range from="10.0.0.1" to="10.0.0.254" />\n\t</ip-filter>',
    );
  });

  test('verifyClientCert with every check rejects a certificate failing any of them', async () => {
    const policy = await policyOf(
      new ApimPolicyBuilder().verifyClientCert({
        verifyCert: true,
        issuer: 'CN=ca',
        subject: 'CN=me',
        thumbprint: 'FF',
      }),
    );

    expect(policy).toContain(
      '<when condition="@(context.Request.Certificate == null || !context.Request.Certificate.VerifyNoRevocation() || context.Request.Certificate.Issuer != "CN=ca" || context.Request.Certificate.SubjectName.Name != "CN=me" || context.Request.Certificate.Thumbprint != "FF")" >',
    );
    expect(policy).toContain('<set-status code="403" reason="Invalid client certificate" />');
  });

  test('verifyClientCert with no checks rejects only a missing certificate', async () => {
    const policy = await policyOf(new ApimPolicyBuilder().verifyClientCert({}));

    expect(policy).toContain('<when condition="@(context.Request.Certificate == null)" >');
  });

  test('forwardToBus authenticates with the identity and posts to the queue with its broker properties', async () => {
    const policy = await policyOf(
      new ApimPolicyBuilder().forwardToBus({
        authClientId: 'uid-client',
        serviceBusName: 'bus1',
        topicOrQueueName: 'orders',
        brokerProperties: { BrokerProperties: '{"Label":"x"}' },
      }),
    );

    expect(policy).toContain(
      '\t<authentication-managed-identity resource="https://servicebus.azure.net" client-id="uid-client" output-token-variable-name="x-forward-to-bus" ignore-error="false"/>',
    );
    expect(policy).toContain(
      '\t<set-header name="Authorization" exists-action="override"> <value>@($"Bearer {context.Variables[&quot;x-forward-to-bus&quot;]}")</value></set-header>',
    );
    expect(policy).toContain('<set-backend-service base-url="https://bus1.servicebus.windows.net" />');
    expect(policy).toContain('<rewrite-uri template="orders/messages" />');
    expect(policy).toContain(
      '\t<set-header name="BrokerProperties" exists-action="append"> <value>{"Label":"x"}</value></set-header>',
    );
  });

  test('forwardToBusIf forwards only when its condition is true', async () => {
    const args = { serviceBusName: 'bus1', topicOrQueueName: 'orders' };
    const on = await policyOf(new ApimPolicyBuilder().forwardToBusIf(true, args));
    const off = await policyOf(new ApimPolicyBuilder().forwardToBusIf(false, args));

    expect(on).toContain('<rewrite-uri template="orders/messages" />');
    expect(off).not.toContain('<rewrite-uri');
  });

  test('replacesResponse adds a find-and-replace on the response', async () => {
    const policy = await policyOf(new ApimPolicyBuilder().replacesResponse({ from: 'internal', to: 'public' }));

    expect(policy).toContain('<find-and-replace from="internal" to="public" />');
  });

  test('setResponseBody adds one branch per status code or condition', async () => {
    const policy = await policyOf(
      new ApimPolicyBuilder().setResponseBody(
        { conditionStatusCode: 404, responseStatusCode: 200, responseBody: '{}' },
        { condition: '@(true)', responseBody: 'ok' },
      ),
    );

    expect(policy).toContain(
      '\t<when condition="@(context.Response.StatusCode == 404)">\n          <set-status code="200" />\n          <set-body>{}</set-body> \n\t</when>',
    );
    expect(policy).toContain(
      '\t<when condition="@(true)">\n          <set-status code="200" />\n          <set-body>ok</set-body>\n\t</when>',
    );
  });

  test('an empty builder adds nothing to the inbound and outbound sections', async () => {
    const policy = await policyOf(new ApimPolicyBuilder());

    expect(policy.slice(policy.indexOf('<inbound>'), policy.indexOf('</inbound>'))).toBe(
      '<inbound>\n      <base />\n      \n  ',
    );
    expect(policy.slice(policy.indexOf('<set-header name="X-AspNet-Version"'), policy.indexOf('</outbound>'))).toBe(
      '<set-header name="X-AspNet-Version" exists-action="delete" />\n      \n      \n  ',
    );
  });
});
