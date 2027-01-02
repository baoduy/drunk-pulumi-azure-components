import * as pulumi from '@pulumi/pulumi';
import { AccessReviewInputs } from '@drunk-pulumi/azure-providers';
import { BaseOptions } from '@drunk-pulumi/azure-providers/BaseProvider';
import { BaseComponent } from '../base';
import { getComponentResourceType } from '../base/helpers';

/** One reviewed group: `name` names its review and keys its id in `reviewIds`. */
export interface AccessReviewTarget {
  name: string;
  groupId: pulumi.Input<string>;
}

/** The review settings of the providers access review resource, applied to every target, plus the targets. */
export type AccessReviewArgs = BaseOptions<Omit<AccessReviewInputs, 'displayName' | 'groupId'>> & {
  targets: AccessReviewTarget[];
};

/** One recurring Entra ID access review per target group. */
export class AccessReview extends BaseComponent<AccessReviewArgs> {
  /** Each review's Entra ID id, keyed by target name. */
  public readonly reviewIds: Record<string, pulumi.Output<string>> = {};

  constructor(name: string, args: AccessReviewArgs, opts?: pulumi.ComponentResourceOptions) {
    super(getComponentResourceType('AccessReview'), name, args, opts);
    // stub: getOutputs throws until the Build implements the component
    this.registerOutputs();
  }

  public getOutputs(): { reviewIds: Record<string, pulumi.Output<string>> } {
    throw new Error('Not implemented: AccessReview');
  }
}
