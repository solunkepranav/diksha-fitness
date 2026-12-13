const { z } = require('zod');

const yesNoSchema = z.enum(['Yes', 'No']).default('No');

const medicalSchema = z.object({
  name: z.string().trim().min(2, 'Full name is required').max(120),
  date: z.string().trim().max(32).optional().default(''),
  telephone: z.string().trim().min(6, 'Telephone is required').max(32),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid Date of Birth (YYYY-MM-DD) is required'),
  height: z.string().trim().min(1, 'Height is required').max(32),
  weight: z.string().trim().max(32).optional().default(''),
  emergencyContact: z.string().trim().min(2, 'Emergency contact is required').max(120),
  relationship: z.string().trim().min(1, 'Relationship is required').max(60),
  address: z.string().trim().min(2, 'Address is required').max(250),
  phone: z.string().trim().min(6, 'Emergency phone is required').max(32),
  physician: z.string().trim().max(120).optional().default(''),
  specialty: z.string().trim().max(120).optional().default(''),
  physicianAddress: z.string().trim().max(250).optional().default(''),
  physicianPhone: z.string().trim().max(32).optional().default(''),
  underDoctorsCare: yesNoSchema,
  underDoctorsCareExplain: z.string().trim().max(400).optional().default(''),
  lastPhysicalExam: z.string().trim().max(100).optional().default(''),
  exerciseStressTest: z.enum(['Yes', 'No', "Don't Know"]).default('No'),
  stressTestResult: z.enum(['', 'Normal', 'Abnormal']).optional().default(''),
  regularMedications: yesNoSchema,
  regularMedicationsList: z.string().trim().max(500).optional().default(''),
  recentlyHospitalized: yesNoSchema,
  recentlyHospitalizedExplain: z.string().trim().max(400).optional().default(''),
  smoke: yesNoSchema,
  pregnant: yesNoSchema,
  alcoholOver3PerWeek: yesNoSchema,
  highStressLevel: yesNoSchema,
  moderatelyActive: yesNoSchema,
  highBloodPressure: yesNoSchema,
  highCholesterol: yesNoSchema,
  diabetes: yesNoSchema,
  familyHistoryPrior55: yesNoSchema,
  familyHeartAttack: yesNoSchema,
  familyStroke: yesNoSchema,
  familyHighBP: yesNoSchema,
});

const signupSchema = z.object({
  email: z.string().trim().email('Valid email is required').max(160),
  password: z.string().min(10, 'Password must be at least 10 characters').max(128),
  consentAccepted: z.literal(true, {
    errorMap: () => ({ message: 'Explicit health-data privacy consent is required.' }),
  }),
  consentPublic: z.boolean().optional().default(false),
  timezone: z.string().trim().max(64).optional().default('Asia/Kolkata'),
  goals: z.object({
    primaryGoal: z.string().trim().min(2).max(120).optional().default('Fat Loss & Lean Tone'),
    startingWeight: z.coerce.number().min(25).max(300),
    targetWeight: z.coerce.number().min(25).max(300),
    weeklySessionsTarget: z.coerce.number().int().min(1).max(7).optional().default(4),
    preferredTime: z.string().trim().max(20).optional().default('07:00 AM'),
    notes: z.string().trim().max(500).optional().default(''),
  }),
  medical: medicalSchema,
});

const quickSignupSchema = z.object({
  quickSignup: z.literal(true),
  name: z.string().trim().min(2, 'Please enter your name').max(120),
  email: z.string().trim().email('Please enter a valid email address').max(160),
  password: z.string().min(10, 'Password must be at least 10 characters').max(128),
  timezone: z.string().trim().max(64).optional().default('Asia/Kolkata'),
});

const onboardingUpdateSchema = z
  .object({
    onboardingStep: z.coerce.number().int().min(1).max(6).optional(),
    consentAccepted: z.boolean().optional(),
    consentPublic: z.boolean().optional(),
    timezone: z.string().trim().max(64).optional(),
    goals: z
      .object({
        primaryGoal: z.string().trim().min(2).max(120).optional(),
        startingWeight: z.coerce.number().min(25).max(300).optional(),
        targetWeight: z.coerce.number().min(25).max(300).optional(),
        preferredDays: z.array(z.enum(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'])).min(1).max(7).optional(),
        weeklySessionsTarget: z.coerce.number().int().min(1).max(7).optional(),
        preferredTime: z.string().trim().max(20).optional(),
        notes: z.string().trim().max(500).optional(),
      })
      .optional(),
    medical: medicalSchema.partial().optional(),
  })
  .strict();

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

// Strict client-editable fields only; server-owned fields (startingWeight, targetWeight, weeklySessionsTarget, gamification, badges, recurringPlan) are disallowed
const clientSelfUpdateSchema = z
  .object({
    timezone: z.string().trim().max(64).optional(),
    consentPublic: z.boolean().optional(),
    publicQuote: z.string().trim().max(220).optional(),
    hideWeightNumbers: z.boolean().optional(),
    leaderboardOptIn: z.boolean().optional(),
    displayAlias: z.string().trim().max(24).nullable().optional(),
    medical: medicalSchema.partial().optional(),
  })
  .strict();

const measurementSchema = z.object({
  weight: z.coerce.number().min(25).max(300),
  waistCm: z.coerce.number().min(30).max(250).nullable().optional(),
  chestCm: z.coerce.number().min(40).max(250).nullable().optional(),
  hipCm: z.coerce.number().min(40).max(250).nullable().optional(),
  armCm: z.coerce.number().min(15).max(90).nullable().optional(),
  note: z.string().trim().max(200).optional().default(''),
});

const checklistToggleSchema = z.object({
  itemId: z.string().trim().min(1).max(80),
});

const deleteAccountSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required to delete your account.'),
});

const adminUpdateClientSchema = z.object({
  trainerNotes: z.string().trim().max(2000).optional(),
  goals: z
    .object({
      primaryGoal: z.string().trim().min(2).max(120).optional(),
      startingWeight: z.coerce.number().min(25).max(300).optional(),
      targetWeight: z.coerce.number().min(25).max(300).optional(),
      weeklySessionsTarget: z.coerce.number().int().min(1).max(7).optional(),
      preferredTime: z.string().trim().max(20).optional(),
    })
    .optional(),
  recurringPlan: z
    .array(
      z.object({
        day: z.enum(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']),
        time: z.string().trim().min(3).max(20),
        durationMin: z.coerce.number().int().min(15).max(180),
        focus: z.string().trim().min(2).max(160),
        clipPreset: z.string().trim().max(40).optional().default('squat-lunge'),
        clipUrl: z.string().trim().max(500).optional().default(''),
        notes: z.string().trim().max(500).optional().default(''),
        mode: z.enum(['gym', 'online']).optional().default('gym'),
        location: z.string().trim().max(120).optional().default('Diksha Studio'),
        exercises: z
          .array(
            z.object({
              id: z.string().trim().max(40).optional(),
              name: z.string().trim().min(1).max(100),
              sets: z.string().trim().max(60),
              clipPreset: z.string().trim().max(40).optional(),
              clipUrl: z.string().trim().max(500).optional(),
              cue: z.string().trim().max(240).optional(),
            })
          )
          .optional()
          .default([]),
      })
    )
    .optional(),
});

const adminSessionPatchSchema = z.object({
  startsAt: z.string().datetime().optional(),
  durationMin: z.coerce.number().int().min(15).max(180).optional(),
  title: z.string().trim().min(2).max(160).optional(),
  mode: z.enum(['gym', 'online']).optional(),
  location: z.string().trim().max(120).optional(),
  status: z.enum(['scheduled', 'pending_verification', 'completed', 'missed', 'cancelled', 'rescheduled']).optional(),
  trainerNote: z.string().trim().max(500).optional(),
});

const leadSchema = z.object({
  name: z.string().trim().min(2, 'Please enter your name.').max(120),
  phone: z.string().trim().min(6, 'Please enter a valid 10-digit Indian mobile number.').max(32),
  goal: z.string().trim().max(200).optional().default(''),
  website: z.string().max(200).optional().default(''),
  company: z.string().max(200).optional().default(''),
  turnstileToken: z.string().max(2048).optional().default(''),
});

const adminLeadPatchSchema = z.object({
  status: z.enum(['new', 'contacted', 'booked', 'not_interested']).optional(),
  notes: z.string().trim().max(2000).optional(),
  contacted: z.boolean().optional(),
  autoContacted: z.boolean().optional(),
});

const adminLeadTemplatesSchema = z.object({
  first_contact_en: z.string().trim().min(1).max(1000).optional(),
  first_contact_hi: z.string().trim().min(1).max(1000).optional(),
  first_contact_mr: z.string().trim().min(1).max(1000).optional(),
  no_answer: z.string().trim().min(1).max(1000).optional(),
  invite_join: z.string().trim().min(1).max(1000).optional(),
});

const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const reminderPrefsSchema = z.object({
  channel: z.enum(['whatsapp', 'push', 'email', 'none']).optional(),
  pushEnabled: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
  morningTime: z.string().regex(hhmmRegex, 'Use HH:MM 24h format').optional(),
  preSessionEnabled: z.boolean().optional(),
  preSessionMin: z.coerce.number().refine((v) => [30, 60, 120].includes(v), 'Must be 30, 60, or 120').optional(),
  restDayNudge: z.boolean().optional(),
  streakNudge: z.boolean().optional(),
  quietStart: z.string().regex(hhmmRegex, 'Use HH:MM 24h format').optional(),
  quietEnd: z.string().regex(hhmmRegex, 'Use HH:MM 24h format').optional(),
  whatsappOptIn: z.boolean().optional(),
  whatsappNumber: z.string().trim().max(32).optional(),
});

const pushSubscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(10),
    auth: z.string().min(6),
  }),
});

const rescheduleRequestSchema = z.object({
  note: z.string().trim().max(300).optional().default('Requested reschedule from reminder'),
});

const clipWatchedSchema = z.object({
  percent: z.coerce.number().min(0).max(100),
});

const checklistXpSchema = z.object({
  xpAmount: z.coerce.number().int().min(0).max(100),
});

const challengeCreateSchema = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().max(300).optional().default(''),
  metric: z.enum(['sessions', 'water', 'clips']),
  targetValue: z.coerce.number().int().min(1).max(1000),
  startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  isTeam: z.boolean().optional().default(false),
  badgeId: z.string().trim().max(60).nullable().optional().default(null),
});

const adminOneOffSessionSchema = z.object({
  title: z.string().trim().min(2).max(160),
  startsAt: z.string().datetime({ offset: true }),
  durationMin: z.coerce.number().int().min(15).max(180).optional().default(45),
  mode: z.enum(['gym', 'online']).optional().default('gym'),
  location: z.string().trim().max(120).optional().default('Diksha Studio'),
  clipId: z.string().trim().max(80).optional(),
  clipUrl: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(500).optional(),
  notifyClient: z.boolean().optional().default(true),
});

const adminClipSchema = z.object({
  id: z.string().trim().max(80).optional(),
  title: z.string().trim().min(2).max(160),
  presetKey: z.string().trim().max(60).optional().default('custom'),
  videoUrl: z.string().trim().max(500).optional().default(''),
  durationSec: z.coerce.number().int().min(5).max(1800).optional().default(45),
  cues: z.string().trim().max(500).optional().default(''),
});

module.exports = {
  signupSchema,
  quickSignupSchema,
  onboardingUpdateSchema,
  loginSchema,
  clientSelfUpdateSchema,
  measurementSchema,
  checklistToggleSchema,
  deleteAccountSchema,
  adminUpdateClientSchema,
  adminSessionPatchSchema,
  adminOneOffSessionSchema,
  adminClipSchema,
  leadSchema,
  adminLeadPatchSchema,
  adminLeadTemplatesSchema,
  reminderPrefsSchema,
  pushSubscribeSchema,
  rescheduleRequestSchema,
  clipWatchedSchema,
  checklistXpSchema,
  challengeCreateSchema,
};
