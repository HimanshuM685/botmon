/**
 * Consent to train botmon's own models on a user's data, as the privacy page describes it. Off until the user says yes.
 * Raise the version when that description changes in a way that matters: everyone is asked again, and nobody's data is
 * used on an older answer.
 */
export const TRAINING_VERSION = 1;

/** Prisma filter: users whose data may go into a training set now. */
export const consented = { trainingConsentAt: { not: null }, trainingVersion: TRAINING_VERSION, deletedAt: null } as const;

type Consent = { trainingConsentAt: Date | null; trainingAnsweredAt: Date | null; trainingVersion: number | null };

export const trainingStatus = (u: Consent | null) => {
  const answered = !!u?.trainingAnsweredAt && u.trainingVersion === TRAINING_VERSION;
  return { answered, on: answered && !!u.trainingConsentAt };
};
