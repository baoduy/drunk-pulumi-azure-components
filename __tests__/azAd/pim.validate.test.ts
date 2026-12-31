import { validatePim } from '../../src/azAd/helpers/pim';

/**
 * DRK-2848 Build — `validatePim` details the spec scenarios do not pin: every allowed expiry passes, and each
 * refusal says which setting is wrong and what it accepts.
 */

describe('validatePim', () => {
  test.each(['P15D', 'P30D', 'P90D', 'P180D', 'P365D'] as const)('accepts the expiry %s', (expiry) => {
    const s = validatePim('ROL DEV OPS', 'member', { eligibleExpiry: expiry, activeExpiry: expiry });

    expect([s.eligibleExpiry, s.activeExpiry]).toEqual([expiry, expiry]);
  });

  test.each([
    {
      settings: { maxActivationHours: 25 },
      message: 'ROL DEV OPS owner: maxActivationHours must be a whole number of hours from 1 to 24, got 25.',
    },
    {
      settings: { activationRequirement: 'Passkey' },
      message: 'ROL DEV OPS owner: activationRequirement must be one of None, MFA, got Passkey.',
    },
    {
      settings: { eligibleExpiry: 'P60D' },
      message: 'ROL DEV OPS owner: eligibleExpiry must be one of P15D, P30D, P90D, P180D, P365D, got P60D.',
    },
    {
      settings: { activeExpiry: 'P730D' },
      message: 'ROL DEV OPS owner: activeExpiry must be one of P15D, P30D, P90D, P180D, P365D, got P730D.',
    },
    {
      settings: { requireApproval: true, approvers: [] },
      message: 'ROL DEV OPS owner: approval is required but no approver is given.',
    },
  ])('refuses $settings', ({ settings, message }) => {
    expect(() => validatePim('ROL DEV OPS', 'owner', settings as object)).toThrow(new Error(message));
  });
});
