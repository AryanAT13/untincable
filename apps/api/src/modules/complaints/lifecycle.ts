import type { ComplaintStatus, Role } from '../../generated/prisma/enums.js';
import { badRequest, conflict, forbidden } from '../../lib/errors.js';

type Transition = {
  from: ComplaintStatus;
  to: ComplaintStatus;
  roles: Role[];
  noteRequired: boolean;
};

/**
 * The complete set of permitted status changes. Anything absent is rejected, so
 * adding a state means adding rows here rather than hunting for conditionals.
 */
export const TRANSITIONS: readonly Transition[] = [
  { from: 'OPEN', to: 'IN_PROGRESS', roles: ['ADMIN'], noteRequired: false },
  { from: 'OPEN', to: 'RESOLVED', roles: ['ADMIN'], noteRequired: true },
  { from: 'IN_PROGRESS', to: 'RESOLVED', roles: ['ADMIN'], noteRequired: true },
  { from: 'IN_PROGRESS', to: 'OPEN', roles: ['ADMIN'], noteRequired: true },
];

export const TERMINAL_STATUS: ComplaintStatus = 'RESOLVED';

export function allowedTargets(from: ComplaintStatus): ComplaintStatus[] {
  return TRANSITIONS.filter((t) => t.from === from).map((t) => t.to);
}

/**
 * Throws unless the transition is permitted for this actor with this note.
 * A resolved complaint is terminal: the 409 carries the follow-up route so the
 * client can offer the only legitimate next step.
 */
export function assertTransition(
  from: ComplaintStatus,
  to: ComplaintStatus,
  role: Role,
  note?: string | null,
) {
  if (from === TERMINAL_STATUS) {
    throw conflict('A resolved complaint is closed and cannot change status', {
      reason: 'TERMINAL_STATUS',
      followUpRoute: 'POST /api/v1/complaints with followUpOfId set to this complaint',
    });
  }

  if (from === to) {
    throw conflict(`This complaint is already ${to}`, { reason: 'NO_OP_TRANSITION' });
  }

  const transition = TRANSITIONS.find((t) => t.from === from && t.to === to);

  if (!transition) {
    throw conflict(`A complaint cannot move from ${from} to ${to}`, {
      reason: 'TRANSITION_NOT_ALLOWED',
      allowedTargets: allowedTargets(from),
    });
  }

  if (!transition.roles.includes(role)) {
    throw forbidden(`Changing status from ${from} to ${to} requires the ADMIN role`);
  }

  if (transition.noteRequired && !note?.trim()) {
    throw badRequest(`Moving a complaint from ${from} to ${to} requires a note`, {
      reason: 'NOTE_REQUIRED',
    });
  }
}
