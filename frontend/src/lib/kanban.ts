export type Priority = "low" | "medium" | "high" | "urgent";
export const priorities: Priority[] = ["low", "medium", "high", "urgent"];

export type Card = {
  id: string;
  title: string;
  details: string;
  assigneeId: string | null;
  priority: Priority;
  // ISO date (YYYY-MM-DD) or null.
  dueDate: string | null;
};

export const cardDefaults = { assigneeId: null, priority: "medium", dueDate: null } satisfies Omit<Card, "id" | "title" | "details">;

export const newCard = (title: string, details: string): Card => ({ id: createId("card"), title, details, ...cardDefaults });

export type Column = {
  id: string;
  title: string;
  cardIds: string[];
};

export type BoardData = {
  columns: Column[];
  cards: Record<string, Card>;
};

export const initialData: BoardData = {
  columns: [
    { id: "col-backlog", title: "Backlog", cardIds: ["card-1", "card-2"] },
    { id: "col-discovery", title: "Discovery", cardIds: ["card-3"] },
    {
      id: "col-progress",
      title: "In Progress",
      cardIds: ["card-4", "card-5"],
    },
    { id: "col-review", title: "Review", cardIds: ["card-6"] },
    { id: "col-done", title: "Done", cardIds: ["card-7", "card-8"] },
  ],
  cards: {
    "card-1": {
      ...cardDefaults,
      id: "card-1",
      title: "Align roadmap themes",
      details: "Draft quarterly themes with impact statements and metrics.",
    },
    "card-2": {
      ...cardDefaults,
      id: "card-2",
      title: "Gather customer signals",
      details: "Review support tags, sales notes, and churn feedback.",
    },
    "card-3": {
      ...cardDefaults,
      id: "card-3",
      title: "Prototype analytics view",
      details: "Sketch initial dashboard layout and key drill-downs.",
    },
    "card-4": {
      ...cardDefaults,
      id: "card-4",
      title: "Refine status language",
      details: "Standardize column labels and tone across the board.",
    },
    "card-5": {
      ...cardDefaults,
      id: "card-5",
      title: "Design card layout",
      details: "Add hierarchy and spacing for scanning dense lists.",
    },
    "card-6": {
      ...cardDefaults,
      id: "card-6",
      title: "QA micro-interactions",
      details: "Verify hover, focus, and loading states.",
    },
    "card-7": {
      ...cardDefaults,
      id: "card-7",
      title: "Ship marketing page",
      details: "Final copy approved and asset pack delivered.",
    },
    "card-8": {
      ...cardDefaults,
      id: "card-8",
      title: "Close onboarding sprint",
      details: "Document release notes and share internally.",
    },
  },
};

const isColumnId = (columns: Column[], id: string) =>
  columns.some((column) => column.id === id);

const findColumnId = (columns: Column[], id: string) => {
  if (isColumnId(columns, id)) {
    return id;
  }
  return columns.find((column) => column.cardIds.includes(id))?.id;
};

export const moveCard = (
  columns: Column[],
  activeId: string,
  overId: string
): Column[] => {
  const activeColumnId = findColumnId(columns, activeId);
  const overColumnId = findColumnId(columns, overId);

  if (!activeColumnId || !overColumnId) {
    return columns;
  }

  const activeColumn = columns.find((column) => column.id === activeColumnId);
  const overColumn = columns.find((column) => column.id === overColumnId);

  if (!activeColumn || !overColumn) {
    return columns;
  }

  const isOverColumn = isColumnId(columns, overId);

  if (activeColumnId === overColumnId) {
    if (isOverColumn) {
      const nextCardIds = activeColumn.cardIds.filter(
        (cardId) => cardId !== activeId
      );
      nextCardIds.push(activeId);
      return columns.map((column) =>
        column.id === activeColumnId
          ? { ...column, cardIds: nextCardIds }
          : column
      );
    }

    const oldIndex = activeColumn.cardIds.indexOf(activeId);
    const newIndex = activeColumn.cardIds.indexOf(overId);

    if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) {
      return columns;
    }

    const nextCardIds = [...activeColumn.cardIds];
    nextCardIds.splice(oldIndex, 1);
    nextCardIds.splice(newIndex, 0, activeId);

    return columns.map((column) =>
      column.id === activeColumnId
        ? { ...column, cardIds: nextCardIds }
        : column
    );
  }

  const activeIndex = activeColumn.cardIds.indexOf(activeId);
  if (activeIndex === -1) {
    return columns;
  }

  const nextActiveCardIds = [...activeColumn.cardIds];
  nextActiveCardIds.splice(activeIndex, 1);

  const nextOverCardIds = [...overColumn.cardIds];
  if (isOverColumn) {
    nextOverCardIds.push(activeId);
  } else {
    const overIndex = overColumn.cardIds.indexOf(overId);
    const insertIndex = overIndex === -1 ? nextOverCardIds.length : overIndex;
    nextOverCardIds.splice(insertIndex, 0, activeId);
  }

  return columns.map((column) => {
    if (column.id === activeColumnId) {
      return { ...column, cardIds: nextActiveCardIds };
    }
    if (column.id === overColumnId) {
      return { ...column, cardIds: nextOverCardIds };
    }
    return column;
  });
};

// crypto.randomUUID() exists only in secure contexts (HTTPS or localhost), and the app may be opened
// over plain HTTP on another host name; getRandomValues works everywhere.
export const createId = (prefix: string) =>
  `${prefix}-${Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;

const updateColumn = (board: BoardData, columnId: string, update: (column: Column) => Column): BoardData => ({
  ...board,
  columns: board.columns.map((column) => (column.id === columnId ? update(column) : column)),
});

export const addCard = (board: BoardData, columnId: string, card: Card): BoardData => ({
  ...updateColumn(board, columnId, (column) => ({ ...column, cardIds: [...column.cardIds, card.id] })),
  cards: { ...board.cards, [card.id]: card },
});

export const updateCard = (board: BoardData, cardId: string, changes: Partial<Omit<Card, "id">>): BoardData => ({
  ...board,
  cards: { ...board.cards, [cardId]: { ...board.cards[cardId], ...changes } },
});

export const deleteCard = (board: BoardData, cardId: string): BoardData => ({
  columns: board.columns.map((column) => ({ ...column, cardIds: column.cardIds.filter((id) => id !== cardId) })),
  cards: Object.fromEntries(Object.entries(board.cards).filter(([id]) => id !== cardId)),
});

export const addColumn = (board: BoardData, column: Column): BoardData => ({
  ...board,
  columns: [...board.columns, column],
});

export const renameColumn = (board: BoardData, columnId: string, title: string): BoardData =>
  updateColumn(board, columnId, (column) => ({ ...column, title }));

export const deleteColumn = (board: BoardData, columnId: string): BoardData => ({
  ...board,
  columns: board.columns.filter((column) => column.id !== columnId),
});

// Moves a card to the end of another column; returns the board unchanged if it is already there.
export const moveCardToColumn = (board: BoardData, cardId: string, columnId: string): BoardData => {
  if (board.columns.find((column) => column.id === columnId)?.cardIds.includes(cardId)) return board;
  return {
    ...board,
    columns: board.columns.map((column) => {
      const cardIds = column.cardIds.filter((id) => id !== cardId);
      return { ...column, cardIds: column.id === columnId ? [...cardIds, cardId] : cardIds };
    }),
  };
};
