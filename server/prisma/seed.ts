import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, TicketCategory, TicketStatus } from '../src/generated/prisma/client.ts';

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

const SAMPLE_TICKETS = [
  {
    subject: 'How do I reset my course password?',
    studentEmail: 'alice.student@example.com',
    studentName: 'Alice Student',
    status: TicketStatus.Open,
    category: TicketCategory.GeneralQuestion,
    body: "Hi, I can't log in to the course portal. Could you tell me how to reset my password?",
  },
  {
    subject: 'Video lectures will not load',
    studentEmail: 'bob.student@example.com',
    studentName: 'Bob Student',
    status: TicketStatus.Open,
    category: TicketCategory.TechnicalQuestion,
    body: 'The lecture videos keep buffering forever and never start playing. I am on Chrome on Windows.',
  },
  {
    subject: 'Refund request for Module 3',
    studentEmail: 'carol.student@example.com',
    studentName: 'Carol Student',
    status: TicketStatus.Open,
    category: TicketCategory.RefundRequest,
    body: 'I would like a refund for module 3. My order number is ORD-12345 and I bought it on the 1st.',
  },
];

async function seedAdmin() {
  const email = process.env.SEED_ADMIN_EMAIL;
  const password = process.env.SEED_ADMIN_PASSWORD;

  if (!email || !password) {
    console.warn('SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set — skipping admin seed.');
    return;
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`Admin already exists: ${email}`);
    return;
  }

  const { auth } = await import('../src/auth/auth.ts');

  const created = await auth.api.createUser({
    body: {
      email,
      password,
      name: 'Admin',
      role: 'admin',
    },
  });

  console.log(`Created admin: ${created.user.email}`);
}

async function seedTickets() {
  if (process.env.NODE_ENV === 'production') {
    console.log('Skipping ticket seed in production.');
    return;
  }

  const count = await prisma.ticket.count();
  if (count > 0) {
    console.log(`Already have ${count} tickets — skipping ticket seed.`);
    return;
  }

  for (const ticket of SAMPLE_TICKETS) {
    await prisma.ticket.create({
      data: {
        subject: ticket.subject,
        studentEmail: ticket.studentEmail,
        studentName: ticket.studentName,
        status: ticket.status,
        assignedCategory: ticket.category,
        messages: {
          create: {
            direction: 'inbound',
            body: ticket.body,
            author: ticket.studentEmail,
          },
        },
      },
    });
  }

  console.log(`Created ${SAMPLE_TICKETS.length} sample tickets.`);
}

async function main() {
  await seedAdmin();
  await seedTickets();
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
