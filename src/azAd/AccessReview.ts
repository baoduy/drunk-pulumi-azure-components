import * as pulumi from '@pulumi/pulumi';
import { AccessReviewInputs, AccessReviewResource } from '@drunk-pulumi/azure-providers';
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

/**
 * One recurring Entra ID access review per target group, each named `<name> - <target name>` and given the same
 * settings. Settings left out take the access review resource's defaults, and the resource refuses invalid ones.
 * Throws, before any review is created, on an empty `targets` list or two targets with the same name.
 * The deploying identity needs the Graph permission `AccessReview.ReadWrite.All`
 * (`InfraPulumiDeployer` option `enableAccessReviewDeployment`).
 */
export class AccessReview extends BaseComponent<AccessReviewArgs> {
  /** Each review's Entra ID id, keyed by target name. */
  public readonly reviewIds: Record<string, pulumi.Output<string>> = {};

  constructor(name: string, args: AccessReviewArgs, opts?: pulumi.ComponentResourceOptions) {
    super(getComponentResourceType('AccessReview'), name, args, opts);

    const { targets, ...settings } = args;
    if (!targets?.length) throw new Error(`AccessReview '${name}': targets must list at least 1 group.`);
    const duplicate = targets.find((t, i) => targets.findIndex((o) => o.name === t.name) !== i);
    if (duplicate)
      throw new Error(`AccessReview '${name}': the target name '${duplicate.name}' is used more than once.`);

    for (const { name: target, groupId } of targets) {
      // Named by target, never by list position, so adding or removing a target leaves the other reviews alone.
      const review = new AccessReviewResource(
        `${name}-${target}`,
        { ...settings, displayName: `${name} - ${target}`, groupId },
        { parent: this },
      );
      this.reviewIds[target] = review.id;
    }

    this.registerOutputs();
  }

  public getOutputs() {
    return { reviewIds: this.reviewIds };
  }
}
