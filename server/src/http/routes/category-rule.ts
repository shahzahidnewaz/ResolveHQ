import type { Prisma } from '../../generated/prisma/client.ts';
import { TicketCategory } from '../../generated/prisma/enums.ts';

export type TicketCategoryFields = {
  assignedCategory: TicketCategory | null;
  aiCategory: TicketCategory | null;
};

export function displayCategory(ticket: TicketCategoryFields): TicketCategory | null {
  return ticket.assignedCategory ?? ticket.aiCategory;
}

export function categoryFilter(category: TicketCategory): Prisma.TicketWhereInput {
  return {
    OR: [{ assignedCategory: category }, { assignedCategory: null, aiCategory: category }],
  };
}
