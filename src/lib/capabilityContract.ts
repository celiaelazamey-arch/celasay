import { NextResponse } from 'next/server';

export type CapabilityState = 'not_configured' | 'unavailable';

export interface CapabilityErrorPayload {
  status: CapabilityState;
  error: 'capability-unavailable';
  capability: string;
  reason: string;
  message: string;
}

const NOT_CONFIGURED_REASONS = new Set([
  'no-api-key-configured',
  'no-live-provider-configured',
  'second-provider-required',
]);

export function capabilityStateForReason(reason: string): CapabilityState {
  return NOT_CONFIGURED_REASONS.has(reason) ? 'not_configured' : 'unavailable';
}

export function capabilityErrorPayload(input: {
  capability: string;
  reason: string;
  message: string;
  status?: CapabilityState;
}): CapabilityErrorPayload {
  return {
    status: input.status ?? capabilityStateForReason(input.reason),
    error: 'capability-unavailable',
    capability: input.capability,
    reason: input.reason,
    message: input.message,
  };
}

export function capabilityErrorResponse(input: {
  capability: string;
  reason: string;
  message: string;
  status?: CapabilityState;
}): NextResponse<CapabilityErrorPayload> {
  return NextResponse.json(capabilityErrorPayload(input), {
    status: 503,
    headers: { 'Retry-After': '30' },
  });
}
