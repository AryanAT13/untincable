/**
 * Builds a society with eight weeks of history. Timestamps are backdated so the
 * dashboard, the overdue queue and the resolution statistics all have something
 * real to show the moment the application is opened — a demonstration of an
 * empty database shows almost none of the behaviour.
 *
 * Safe to re-run: it clears the tables it owns first.
 */
import bcrypt from 'bcryptjs';
import { prisma } from '../src/db.js';
import type { ComplaintCategory, ComplaintStatus, Priority } from '../src/generated/prisma/enums.js';

const PASSWORD = process.env.SEED_PASSWORD ?? 'Password123!';
const DAY = 86_400_000;
const now = Date.now();
const daysAgo = (days: number, hour = 10) => {
  const date = new Date(now - days * DAY);
  date.setHours(hour, (days * 17) % 60, 0, 0);
  return date;
};

// Deterministic, so every run produces the same society.
let seedState = 20260822;
const random = () => ((seedState = (seedState * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;

const RESIDENTS = [
  { name: 'Priya Sharma', email: 'resident@society.test', tower: 'B', flatNumber: '402', verified: true },
  { name: 'Rohan Mehta', email: 'resident2@society.test', tower: 'A', flatNumber: '104', verified: true },
  { name: 'Ananya Iyer', email: 'ananya@society.test', tower: 'B', flatNumber: '301', verified: true },
  { name: 'Vikram Desai', email: 'vikram@society.test', tower: 'A', flatNumber: '702', verified: true },
  { name: 'Fatima Khan', email: 'fatima@society.test', tower: 'C', flatNumber: '205', verified: true },
  { name: 'Arjun Nair', email: 'arjun@society.test', tower: 'B', flatNumber: '106', verified: true },
  { name: 'Meera Joshi', email: 'meera@society.test', tower: 'C', flatNumber: '501', verified: false },
  { name: 'Sanjay Rao', email: 'sanjay@society.test', tower: 'A', flatNumber: '303', verified: false },
];

type Draft = {
  category: ComplaintCategory;
  description: string;
  resident: number;
  raisedDaysAgo: number;
  priority?: Priority;
  resolveAfterHours?: number;
  startAfterHours?: number;
  escalate?: boolean;
  followUpOf?: number;
};

/** Tower B's lift recurs deliberately, so "issues that keep coming back" is visible. */
const DRAFTS: Draft[] = [
  { category: 'LIFT', description: 'The lift in B block stops between the third and fourth floors and the doors stay shut for about a minute.', resident: 0, raisedDaysAgo: 54, priority: 'HIGH', startAfterHours: 3, resolveAfterHours: 28 },
  { category: 'LIFT', description: 'B block lift is making a grinding noise on the way up and shudders before it stops.', resident: 2, raisedDaysAgo: 38, priority: 'HIGH', startAfterHours: 5, resolveAfterHours: 41 },
  { category: 'LIFT', description: 'The lift doors in B block close while people are still stepping in. My daughter was caught last night.', resident: 5, raisedDaysAgo: 12, priority: 'HIGH', startAfterHours: 2, escalate: true },
  { category: 'LIFT', description: 'B block lift is out of service again and there is no notice in the lobby.', resident: 0, raisedDaysAgo: 3, priority: 'HIGH', followUpOf: 0 },

  { category: 'WATER_SUPPLY', description: 'No water on the B block riser since yesterday evening. Neighbours on the same stack have the same problem.', resident: 0, raisedDaysAgo: 47, priority: 'HIGH', startAfterHours: 2, resolveAfterHours: 19 },
  { category: 'WATER_SUPPLY', description: 'Water pressure on the upper floors of A block drops to nothing after 9pm.', resident: 3, raisedDaysAgo: 26, priority: 'MEDIUM', startAfterHours: 20, resolveAfterHours: 96 },
  { category: 'WATER_SUPPLY', description: 'Tank overflow on the C block terrace is running down the outside wall all morning.', resident: 4, raisedDaysAgo: 6, priority: 'MEDIUM', startAfterHours: 8 },

  { category: 'PLUMBING', description: 'Water is leaking from the bathroom ceiling and the floor stays wet through the day.', resident: 2, raisedDaysAgo: 44, startAfterHours: 6, resolveAfterHours: 52 },
  { category: 'PLUMBING', description: 'The kitchen drain in my flat backs up whenever the flat above runs their washing machine.', resident: 5, raisedDaysAgo: 21, startAfterHours: 12, resolveAfterHours: 130 },
  { category: 'PLUMBING', description: 'Leak under the sink has come back in the same place it was repaired last month.', resident: 2, raisedDaysAgo: 9, followUpOf: 7 },

  { category: 'ELECTRICAL', description: 'Corridor light on the fourth floor of B block has been flickering for over a week.', resident: 0, raisedDaysAgo: 33, priority: 'LOW', startAfterHours: 40, resolveAfterHours: 150 },
  { category: 'ELECTRICAL', description: 'The common area socket near the clubhouse entrance sparks when anything is plugged in.', resident: 3, raisedDaysAgo: 15, priority: 'HIGH', startAfterHours: 4, resolveAfterHours: 30 },
  { category: 'ELECTRICAL', description: 'Half the parking level lights are out and it is completely dark at the far end.', resident: 4, raisedDaysAgo: 2, priority: 'MEDIUM' },

  { category: 'SECURITY', description: 'The main gate barrier was left open overnight and there was nobody at the desk.', resident: 1, raisedDaysAgo: 29, priority: 'HIGH', startAfterHours: 1, resolveAfterHours: 22 },
  { category: 'SECURITY', description: 'Intercom in A block has not worked for two weeks, so visitors cannot be announced.', resident: 1, raisedDaysAgo: 18, startAfterHours: 30 },

  { category: 'HOUSEKEEPING', description: 'Rubbish has not been collected from the B block chute for three days and the smell reaches the second floor.', resident: 5, raisedDaysAgo: 24, startAfterHours: 5, resolveAfterHours: 26 },
  { category: 'HOUSEKEEPING', description: 'The staircase between the fifth and sixth floors of C block has not been cleaned this week.', resident: 4, raisedDaysAgo: 5, priority: 'LOW' },

  { category: 'PARKING', description: 'A car with no society sticker has been parked in bay A-104 for four days.', resident: 1, raisedDaysAgo: 20, priority: 'LOW', startAfterHours: 48, resolveAfterHours: 120 },
  { category: 'PEST_CONTROL', description: 'Cockroaches around the ground floor bin area near B block, worse after the evening collection.', resident: 2, raisedDaysAgo: 11, startAfterHours: 24 },
  { category: 'COMMON_AREA', description: 'A broken tile on the B block staircase landing is a trip hazard, especially at night.', resident: 0, raisedDaysAgo: 8, priority: 'MEDIUM', startAfterHours: 16 },
  { category: 'COMMON_AREA', description: 'The children’s play area gate does not latch, so it swings open onto the driveway.', resident: 3, raisedDaysAgo: 1, priority: 'MEDIUM' },
  { category: 'OTHER', description: 'Society noticeboard glass in the A block lobby is cracked and the notices get wet.', resident: 1, raisedDaysAgo: 4, priority: 'LOW' },
];

const NOTICES = [
  { title: 'Lift modernisation in B block', body: 'The B block lift will be out of service on Sunday between 9am and 2pm while the door sensors and controller are replaced. Please use the A block lift or the staircase. We expect this to resolve the repeated door faults reported over the last two months.', isImportant: true, daysAgo: 2 },
  { title: 'Water tank cleaning — Saturday', body: 'All overhead tanks will be cleaned this Saturday. Supply will be interrupted between 10am and 1pm. Please store what you need for the morning.', isImportant: true, daysAgo: 9 },
  { title: 'Monthly society meeting', body: 'The monthly meeting is on the last Saturday of the month at 6pm in the clubhouse. The agenda includes the lift contract renewal and the parking allocation review.', isImportant: false, daysAgo: 5 },
  { title: 'Festival decoration schedule', body: 'Decorations for the common areas go up next week. Residents who would like to help should leave their name with the security desk.', isImportant: false, daysAgo: 14 },
  { title: 'Diwali fireworks reminder', body: 'Fireworks are permitted in the open ground only, until 10pm. Please keep the driveway and parking levels clear.', isImportant: false, daysAgo: 40, expiresInDays: -12 },
];

async function main() {
  console.log('Clearing existing data…');
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "ComplaintEvent","ComplaintPhoto","Complaint","Notice","EmailLog","User","Settings" RESTART IDENTITY CASCADE',
  );

  await prisma.settings.create({ data: { id: 1 } });
  const settings = await prisma.settings.findUniqueOrThrow({ where: { id: 1 } });
  const passwordHash = await bcrypt.hash(PASSWORD, 10);

  const admin = await prisma.user.create({
    data: {
      email: 'admin@society.test',
      name: 'Society Admin',
      role: 'ADMIN',
      isVerified: true,
      passwordHash,
      createdAt: daysAgo(60),
    },
  });

  const residents = [];
  for (const [index, resident] of RESIDENTS.entries()) {
    residents.push(
      await prisma.user.create({
        data: {
          email: resident.email,
          name: resident.name,
          role: 'RESIDENT',
          tower: resident.tower,
          flatNumber: resident.flatNumber,
          phone: `9${(800000000 + index * 137911).toString().slice(0, 9)}`,
          isVerified: resident.verified,
          passwordHash,
          createdAt: daysAgo(58 - index),
        },
      }),
    );
  }
  console.log(`Created 1 administrator and ${residents.length} residents.`);

  const thresholdFor = (priority: Priority) =>
    priority === 'HIGH'
      ? settings.overdueDaysHigh
      : priority === 'LOW'
        ? settings.overdueDaysLow
        : settings.overdueDaysMedium;

  const created: Array<{ id: string; code: number }> = [];

  for (const draft of DRAFTS) {
    const resident = residents[draft.resident]!;
    const raisedAt = daysAgo(draft.raisedDaysAgo, 9 + Math.floor(random() * 9));
    const priority = draft.priority ?? 'MEDIUM';
    const parent = draft.followUpOf === undefined ? null : created[draft.followUpOf]!;

    const status: ComplaintStatus =
      draft.resolveAfterHours !== undefined
        ? 'RESOLVED'
        : draft.startAfterHours !== undefined
          ? 'IN_PROGRESS'
          : 'OPEN';

    const resolvedAt =
      draft.resolveAfterHours === undefined
        ? null
        : new Date(raisedAt.getTime() + draft.resolveAfterHours * 3_600_000);

    const complaint = await prisma.complaint.create({
      data: {
        title: draft.description.split(/(?<=[.!?])\s/, 1)[0]!.slice(0, 120),
        description: draft.description,
        category: draft.category,
        status,
        priority,
        tower: resident.tower,
        flatNumber: resident.flatNumber,
        createdById: resident.id,
        followUpOfId: parent?.id ?? null,
        createdAt: raisedAt,
        dueAt: new Date(raisedAt.getTime() + thresholdFor(priority) * DAY),
        resolvedAt,
        escalatedAt: draft.escalate
          ? new Date(raisedAt.getTime() + 6 * 3_600_000)
          : null,
      },
    });
    created.push(complaint);

    const events: Array<{
      type: 'CREATED' | 'STATUS_CHANGED' | 'PRIORITY_CHANGED' | 'ESCALATED' | 'NOTE_ADDED' | 'FOLLOW_UP_LINKED';
      at: Date;
      actorId: string;
      actorRole: 'RESIDENT' | 'ADMIN';
      fromValue?: string;
      toValue?: string;
      note?: string;
    }> = [
      { type: 'CREATED', at: raisedAt, actorId: resident.id, actorRole: 'RESIDENT', toValue: 'OPEN' },
    ];

    if (draft.priority && draft.priority !== 'MEDIUM') {
      events.push({
        type: 'PRIORITY_CHANGED',
        at: new Date(raisedAt.getTime() + 3_600_000),
        actorId: admin.id,
        actorRole: 'ADMIN',
        fromValue: 'MEDIUM',
        toValue: draft.priority,
        note: draft.priority === 'HIGH' ? 'Affects the whole stack; treating as urgent.' : undefined,
      });
    }

    if (draft.startAfterHours !== undefined) {
      events.push({
        type: 'STATUS_CHANGED',
        at: new Date(raisedAt.getTime() + draft.startAfterHours * 3_600_000),
        actorId: admin.id,
        actorRole: 'ADMIN',
        fromValue: 'OPEN',
        toValue: 'IN_PROGRESS',
        note: pick([
          'Contractor has been called out.',
          'Assigned to the maintenance team for this week.',
          'Inspected on site; parts ordered.',
        ]),
      });
    }

    if (draft.escalate) {
      events.push({
        type: 'ESCALATED',
        at: new Date(raisedAt.getTime() + 6 * 3_600_000),
        actorId: admin.id,
        actorRole: 'ADMIN',
        note: 'Third fault of this kind this month; raised with the contractor directly.',
      });
    }

    if (resolvedAt) {
      events.push({
        type: 'STATUS_CHANGED',
        at: resolvedAt,
        actorId: admin.id,
        actorRole: 'ADMIN',
        fromValue: 'IN_PROGRESS',
        toValue: 'RESOLVED',
        note: pick([
          'Repaired and tested on site; resident confirmed it is working.',
          'Part replaced and the area cleaned up afterwards.',
          'Contractor completed the work and signed off.',
        ]),
      });
    }

    await prisma.complaintEvent.createMany({
      data: events.map((event) => ({
        complaintId: complaint.id,
        type: event.type,
        actorId: event.actorId,
        actorRole: event.actorRole,
        fromValue: event.fromValue ?? null,
        toValue: event.toValue ?? null,
        note: event.note ?? null,
        createdAt: event.at,
      })),
    });

    if (parent) {
      await prisma.complaintEvent.create({
        data: {
          complaintId: parent.id,
          type: 'FOLLOW_UP_LINKED',
          actorId: resident.id,
          actorRole: 'RESIDENT',
          toValue: String(complaint.code),
          createdAt: raisedAt,
        },
      });
    }
  }
  console.log(`Created ${created.length} complaints with backdated history.`);

  for (const notice of NOTICES) {
    await prisma.notice.create({
      data: {
        title: notice.title,
        body: notice.body,
        isImportant: notice.isImportant,
        createdById: admin.id,
        createdAt: daysAgo(notice.daysAgo, 11),
        expiresAt:
          notice.expiresInDays === undefined
            ? null
            : daysAgo(notice.daysAgo - notice.expiresInDays, 23),
      },
    });
  }
  console.log(`Created ${NOTICES.length} notices.`);

  const overdue = await prisma.complaint.count({
    where: { status: { not: 'RESOLVED' }, dueAt: { lt: new Date() } },
  });
  const resolved = await prisma.complaint.count({ where: { status: 'RESOLVED' } });

  console.log('');
  console.log(`Done. ${created.length} complaints — ${resolved} resolved, ${overdue} overdue.`);
  console.log('');
  console.log('  admin@society.test     administrator');
  console.log('  resident@society.test  resident, flat B-402, several complaints');
  console.log('  meera@society.test     resident awaiting flat confirmation');
  console.log(`  password for all accounts: ${PASSWORD}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
