import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, TicketCategory, TicketStatus } from '../src/generated/prisma/client.ts';

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

const SAMPLE_TICKETS = [
  {
    subject: 'Password reset link says it has expired',
    studentName: 'Priya Sharma',
    studentEmail: 'priya.sharma@example.com',
    status: TicketStatus.Open,
    category: TicketCategory.TechnicalQuestion,
    body: 'Hi, I asked for a password reset twice this morning, but both links say they have expired when I open them. I need to get into the course portal before tonight.',
    summary: 'Cannot sign in because password reset links show as expired. Needs access today.',
  },
  {
    subject: 'Lecture 4 video keeps buffering',
    studentName: 'Marcus Johnson',
    studentEmail: 'marcus.johnson@example.com',
    status: TicketStatus.Open,
    category: TicketCategory.TechnicalQuestion,
    body: 'The video for lecture 4 in module 2 buffers forever and never starts. I am using Chrome on Windows 11, and other websites load fine.',
    summary: 'Lecture 4 video in module 2 never starts in Chrome on Windows 11.',
  },
  {
    subject: 'Refund for Module 3, bought by mistake',
    studentName: 'Fatima Al-Sayed',
    studentEmail: 'fatima.al-sayed@example.com',
    status: TicketStatus.Open,
    category: TicketCategory.RefundRequest,
    body: 'I bought module 3 three days ago by mistake, because I meant to buy module 2. I have not opened it. My order number is ORD-48213. Can I have a refund?',
    summary:
      'Requests a refund for module 3 (order ORD-48213), bought by mistake 3 days ago and not opened.',
  },
  {
    subject: 'Extension for the Module 4 assignment',
    studentName: 'Daniel Okafor',
    studentEmail: 'daniel.okafor@example.com',
    status: TicketStatus.Open,
    category: TicketCategory.GeneralQuestion,
    body: 'I was in hospital last week and have a medical certificate. The module 4 assignment is due on Friday. Could I have one more week?',
    summary:
      'Asks for a one-week extension on the module 4 assignment and has a medical certificate.',
  },
  {
    subject: 'Where are the exercise files for Module 2?',
    studentName: 'Mei Lin Chen',
    studentEmail: 'mei.lin.chen@example.com',
    status: TicketStatus.Resolved,
    category: TicketCategory.GeneralQuestion,
    body: 'I can see the slides for module 2, but I cannot find the exercise files. Where are they?',
    summary: 'Cannot find the exercise files for module 2.',
    reply:
      'Hi Mei Lin, the exercise files are in the "Materials" section of module 2 on the course home page. Select the download icon next to each file name.',
  },
  {
    subject: 'Charged twice for the same course',
    studentName: 'Lucas Oliveira',
    studentEmail: 'lucas.oliveira@example.com',
    status: TicketStatus.Resolved,
    category: TicketCategory.RefundRequest,
    body: 'My bank statement shows two payments for the same course on the same day. The order numbers are ORD-51877 and ORD-51878. Please refund one of them.',
    summary:
      'Charged twice for one course (orders ORD-51877 and ORD-51878) and wants one payment refunded.',
    reply:
      'Hi Lucas, thank you for the order numbers. We have received your refund request and are reviewing it. You will hear back from us within 3 working days.',
  },
  {
    subject: 'No transcript for Lecture 7',
    studentName: 'Sofia Rossi',
    studentEmail: 'sofia.rossi@example.com',
    status: TicketStatus.Closed,
    category: TicketCategory.TechnicalQuestion,
    body: 'Lecture 7 has no transcript in the materials section. All the earlier lectures have one. Could you add it?',
    summary: 'The transcript for lecture 7 is missing from the materials section.',
    reply:
      'Hi Sofia, thanks for letting us know. We have added the lecture 7 transcript to the materials section.',
  },
  {
    subject: 'Can I still access materials after the course ends?',
    studentName: 'Arjun Mehta',
    studentEmail: 'arjun.mehta@example.com',
    status: TicketStatus.Closed,
    category: TicketCategory.GeneralQuestion,
    body: 'My course finishes next month. Will I still be able to download the slides and exercise files afterwards?',
    summary: 'Asks whether course materials stay available after the course ends.',
    reply:
      'Hi Arjun, yes. The files stay in the archive section of the course home page for 12 months after the course ends.',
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
      name: 'Zahid Newaz',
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
        aiCategory: ticket.category,
        categoryStatus: 'complete',
        aiSummary: ticket.summary,
        summaryStatus: 'complete',
        messages: {
          create: [
            {
              direction: 'inbound',
              body: ticket.body,
              author: ticket.studentEmail,
            },
            ...(ticket.reply
              ? [
                  {
                    direction: 'outbound' as const,
                    body: ticket.reply,
                    author: 'support@example.com',
                    // A second later, so the reply always sorts after the question.
                    createdAt: new Date(Date.now() + 1000),
                  },
                ]
              : []),
          ],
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
    content: `You can reset your password yourself from the course portal. It takes about two minutes.

How to reset it:
1. Open the sign-in page of the course portal and select "Forgot password".
2. Enter the email address you used to buy the course.
3. Open the email titled "Reset your password" and select the link inside.
4. Choose a new password of at least 8 characters, then sign in with it.

The link is valid for 60 minutes and works only once. Requesting a new link cancels the earlier ones, so always use the most recent email.

If the link says it has expired:
Request one new link, wait for it to arrive, and open only that one. Some work and school email systems open links automatically to scan them, which uses the link up. If that happens, use a personal email address if one is on the account, or contact support.

If no email arrives within 10 minutes:
Check the spam folder and confirm the address matches the one on your receipt.

If the new password is rejected:
Your browser may be filling in the old one. Delete the saved password and type the new one by hand.

When to escalate: if two fresh links have failed, support can send a temporary password after confirming the order number.`,
  },
  {
    title: 'Lecture videos will not load or keep buffering',
    slug: 'lecture-videos-will-not-load',
    content: `Most playback problems are fixed by one of the steps below. Try them in order.

1. Reload the page. A video left open for several hours can lose its session.
2. Lower the quality. Select the gear icon on the player and choose 480p. If this helps, the connection is too slow for HD. We recommend at least 5 Mbps for 720p.
3. Open the lecture in a private or incognito window. If it plays there, an ad blocker, a privacy extension or old cached files are the cause. Allow the course portal in the extension, or clear the cache.
4. Update your browser. The player supports the current versions of Chrome, Edge, Firefox and Safari. Internet Explorer is not supported.
5. Try another network, such as a phone hotspot. Office and campus networks sometimes block video streaming.

If the video still does not play, send support:
- the module and lecture number
- your browser and operating system
- the exact error message, or a screenshot of the player
- the time in the video where it stops

When to escalate: if the same lecture fails for more than one student, report it to the content team as a broken recording.`,
  },
  {
    title: 'How refunds work',
    slug: 'how-refunds-work',
    content: `You can ask for a refund within 14 days of buying a module, as long as you have not started it.

A refund is normally approved when:
- you ask within 14 days and have not opened any lecture or file in the module
- you were charged twice for the same module
- the module was not delivered as described

A refund is not normally approved once you have started the module, or after 14 days.

How to ask:
Email support with your order number (it starts with "ORD-" and is on your receipt), the date you bought the module and the reason.

What happens next:
Support reviews the request and replies within 3 working days. An approved refund goes back to the original payment method, and your bank may take 5 to 10 working days to show it.

Bought the wrong module? Ask for a refund of that one and buy the correct module separately. Payments cannot be moved between modules.

For support agents: check the first-access date in the order history before replying. Do not promise an amount or a refund date until the request is approved. For a double charge, confirm both order numbers and escalate to the billing team.`,
  },
  {
    title: 'Course deadlines and extensions',
    slug: 'course-deadlines-and-extensions',
    content: `Each module has its own deadline, shown in the "Your progress" section of the course home page. Deadlines close at 23:59 in the time zone set on your profile.

You can ask for an extension when something outside your control stops you from finishing, for example:
- illness or a hospital stay
- a death in the family
- travel disruption or an urgent work commitment

How to ask:
Email support before the deadline with the module number, the new date you need and one supporting document, such as a medical certificate, a death certificate or a letter from your employer.

Support replies within 3 working days. Extensions are usually up to 14 days. Your original deadline stays in place until you receive written approval, so submit what you can in the meantime.

If the deadline has already passed, you can still write to us, but a course coordinator has to decide and approval is less likely.

For support agents: acknowledge the request, but do not say it will be granted before it is approved. Pass any request made after the deadline to a course coordinator.`,
  },
  {
    title: 'Finding and downloading course materials',
    slug: 'finding-and-downloading-course-materials',
    content: `All files for your course are on the course home page.

Where to look:
Open the module, then select "Materials". You will find the lecture slides (PDF), transcripts (text files) and exercise files (ZIP).

To download:
Select the download icon next to a file name. To get everything in a module at once, select "Download all" at the top of the list.

Exercise files:
Unzip the folder before opening the files. Files marked "submission" cannot be edited in the browser: download the file, edit it on your computer, then upload it under "Assignments".

Transcripts:
Every lecture should have a transcript, with the same text as the video captions. If one is missing, tell support the module and lecture number.

After your course ends:
Materials stay in the "Archive" section of the course home page for 12 months. Download anything you want to keep before then.

If a download fails, try a different browser and check that your device has enough free space.`,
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