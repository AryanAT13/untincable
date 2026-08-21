import bcrypt from 'bcryptjs';
import { prisma } from '../src/db.js';

const password = process.env.SEED_PASSWORD ?? 'Password123!';

const residents = [
  { email: 'resident@society.test', name: 'Priya Sharma', tower: 'B', flatNumber: '402' },
  { email: 'resident2@society.test', name: 'Rohan Mehta', tower: 'A', flatNumber: '104' },
];

async function main() {
  await prisma.settings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });

  const passwordHash = await bcrypt.hash(password, 10);

  await prisma.user.upsert({
    where: { email: 'admin@society.test' },
    update: {},
    create: {
      email: 'admin@society.test',
      name: 'Society Admin',
      role: 'ADMIN',
      passwordHash,
      isVerified: true,
    },
  });

  for (const resident of residents) {
    await prisma.user.upsert({
      where: { email: resident.email },
      update: {},
      create: { ...resident, role: 'RESIDENT', passwordHash, isVerified: true },
    });
  }

  console.log(`Seeded 1 admin and ${residents.length} residents. Password: ${password}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
