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
  {
    subject: 'Where do I download the exercise files?',
    studentEmail: 'dan.student@example.com',
    studentName: 'Dan Student',
    status: TicketStatus.Resolved,
    category: TicketCategory.GeneralQuestion,
    body: 'I can see the slides but I cannot find the exercise files for module 2.',
  },
  {
    subject: 'Can I get an extension on the module 4 deadline?',
    studentEmail: 'eve.student@example.com',
    studentName: 'Eve Student',
    status: TicketStatus.Closed,
    category: TicketCategory.TechnicalQuestion,
    body: 'I have a medical certificate for the week of the deadline. Is an extension possible?',
  },
  {
    subject: 'The caption file for lecture 7 is missing',
    studentEmail: 'frank.student@example.com',
    studentName: 'Frank Student',
    status: TicketStatus.Resolved,
    category: TicketCategory.TechnicalQuestion,
    body: 'Lecture 7 has no transcript in the materials section.',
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

const KNOWLEDGE_ARTICLES = [
  {
    title: 'Resetting your course password',
    slug: 'resetting-your-course-password',
    content: `Students can reset their own password from the course portal without contacting support.

Steps:
1. Go to the sign-in page of the course portal.
2. Select "Forgot password".
3. Enter the email address the course was purchased with.
4. Open the reset link in the email and choose a new password.

The reset link is valid for 60 minutes. If it has expired, request a new one — the previous link stops working as soon as a new one is issued.

If the student does not receive the email, check that the address matches the one used at checkout, and look in the spam folder. Course mail is sent from no-reply@course.example.com.

If the student still cannot sign in after resetting, ask them to confirm the portal shows a specific error message. A "wrong password" message after a successful reset usually means the old password was saved in a browser password manager, which can be updated by signing in once and choosing "update password" when prompted.`,
  },
  {
    title: 'Lecture videos will not load or keep buffering',
    slug: 'lecture-videos-will-not-load',
    content: `Lecture videos that buffer indefinitely are almost always caused by one of four things. Work through them in order.

1. Browser cache. Clear the cache for the portal domain only, then reload. This resolves most single-video problems.
2. Network. Ask the student to try the video on a different network, such as a phone hotspot. If it plays there, the issue is their connection rather than the portal.
3. Browser and extensions. Ad blockers and privacy extensions sometimes block the video player. Ask the student to retry in a private window with extensions disabled.
4. Video format. Some older browsers cannot play the HLS stream used for lectures. The current versions of Chrome, Edge, Firefox and Safari all support it.

If the video still fails on a private window, on a different network, in a current browser, ask the student for the exact error text shown on the page and the approximate timestamp of the video. That information identifies the specific recording.`,
  },
  {
    title: 'How refunds work',
    slug: 'how-refunds-work',
    content: `Refund requests are handled by the support team and are not completed automatically.

A student can request a refund when they have purchased a module and then asked for a refund within 14 days of the purchase, when the module was not accessed at all, or when the module was not delivered as described. A refund is not normally available once a module has been started, because the content has been delivered.

To process a refund:
1. Confirm the order number from the student. It begins with "ORD-" and is 5 to 10 characters long.
2. Confirm the date of purchase.
3. Check whether the student has accessed the module. The order history shows a first-access date.
4. Confirm the refund grounds against the criteria above.

If the grounds are met, the refund is issued to the original payment method. The bank then takes 5 to 10 working days to show the money.

Do not promise a specific amount or date of refund in the reply. Confirm that the request is being reviewed and that the student will hear back within 3 working days.`,
  },
  {
    title: 'Course deadlines and extensions',
    slug: 'course-deadlines-and-extensions',
    content: `Course deadlines are set per module and are visible on the course home page, in the "Your progress" section.

Deadline extensions are granted by the support team. An extension is normally available when the student has a documented reason such as a medical certificate, a bereavement, or a documented travel disruption, and when the request is made before the deadline passes.

To handle a deadline extension request:
1. Ask which module the deadline applies to and what the new deadline would need to be.
2. Ask for evidence of the reason. A medical certificate, a death certificate, or an employer letter is enough. A note saying "I was unwell" is not.
3. Confirm the deadline has not already passed. If it has, pass the request to a human colleague, because extensions after the deadline need a decision that support cannot make alone.

Confirm to the student that the request has been received and is being reviewed. Do not confirm that an extension will be granted before it has been approved.`,
  },
  {
    title: 'Finding and downloading course materials',
    slug: 'finding-and-downloading-course-materials',
    content: `Slides, transcripts and exercise files are available from the course home page.

Each module has a "Materials" section listing every file for that module. Files can be viewed in the browser or downloaded by selecting the download icon next to the file name.

Exercise files that are marked "submission" can be downloaded but not edited in the browser. If a student needs to edit a submission file, they should download it, edit it locally and upload the changed file.

Transcripts are provided for every lecture as a text file. A transcript is the same text that appears in the captions, not a written summary.

Older files from a previous run of the course remain in the archive section of the course home page for 12 months after the course ends.`,
  },
];

async function seedKnowledgeArticles() {
  const count = await prisma.knowledgeArticle.count();
  if (count > 0) {
    console.log(`Already have ${count} knowledge articles — skipping knowledge seed.`);
    return;
  }

  for (const article of KNOWLEDGE_ARTICLES) {
    await prisma.knowledgeArticle.create({ data: article });
  }

  console.log(`Created ${KNOWLEDGE_ARTICLES.length} knowledge articles.`);
}

async function main() {
  await seedAdmin();
  await seedTickets();
  await seedKnowledgeArticles();
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
