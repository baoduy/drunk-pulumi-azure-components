import * as devices from '@pulumi/azure-native/iothub';
import * as pulumi from '@pulumi/pulumi';
import { BaseResourceComponent, CommonBaseArgs } from '../base';
import * as types from '../types';

export interface IoTHubArgs extends CommonBaseArgs, Pick<devices.IotHubResourceArgs, 'properties' | 'sku'> {
  /** Turn off shared-access-policy (key) auth, leaving Entra ID as the only way in. */
  disableLocalAuth?: pulumi.Input<boolean>;
}

export class IoTHub extends BaseResourceComponent<IoTHubArgs> {
  public readonly id: pulumi.Output<string>;
  public readonly resourceName: pulumi.Output<string>;

  constructor(name: string, args: IoTHubArgs, opts?: pulumi.ComponentResourceOptions) {
    super('IoTHub', name, args, opts);

    const { rsGroup, enableResourceIdentity, defaultUAssignedId, disableLocalAuth, ...props } = args;

    const iot = new devices.IotHubResource(
      name,
      {
        ...props,
        ...rsGroup,

        identity:
          enableResourceIdentity || defaultUAssignedId
            ? {
                type: defaultUAssignedId
                  ? enableResourceIdentity
                    ? devices.ResourceIdentityType.SystemAssigned_UserAssigned
                    : devices.ResourceIdentityType.UserAssigned
                  : devices.ResourceIdentityType.SystemAssigned,
                userAssignedIdentities: defaultUAssignedId ? [defaultUAssignedId.id] : undefined,
              }
            : undefined,

        properties: {
          enableFileUploadNotifications: false,
          features: devices.Capabilities.None,
          messagingEndpoints: {
            fileNotifications: {
              lockDurationAsIso8601: 'PT1M',
              maxDeliveryCount: 10,
              ttlAsIso8601: 'PT1H',
            },
          },
          minTlsVersion: '1.2',
          ...props?.properties,
          // The dedicated arg wins over the same key inside `properties`, when given.
          ...(disableLocalAuth === undefined ? {} : { disableLocalAuth }),
        },
      },
      { ...opts, parent: this },
    );

    this.id = iot.id;
    this.resourceName = iot.name;

    this.registerOutputs();
  }

  public getOutputs(): types.ResourceOutputs {
    return {
      id: this.id,
      resourceName: this.resourceName,
      resourceGroupName: pulumi.output(this.args.rsGroup.resourceGroupName),
    };
  }
}
