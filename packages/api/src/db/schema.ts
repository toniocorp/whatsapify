import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const chats = sqliteTable('chats', {
  id: text('id').primaryKey(),
  whatsappId: text('whatsapp_id').notNull().unique(),
  name: text('name').notNull(),
});

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  googleSubject: text('google_subject').unique(),
  preferredPseudo: text('preferred_pseudo'),
});

export const userAliases = sqliteTable(
  'user_aliases',
  {
    chatId: text('chat_id')
      .notNull()
      .references(() => chats.id),
    pseudo: text('pseudo').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
  },
  (table) => [
    primaryKey({ columns: [table.chatId, table.pseudo] }),
    index('user_aliases_user_idx').on(table.userId),
  ],
);

export const messages = sqliteTable(
  'messages',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    chatId: text('chat_id')
      .notNull()
      .references(() => chats.id),
    sourceMessageId: text('source_message_id').notNull(),
    authorPseudo: text('author_pseudo').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    body: text('body').notNull(),
    sentAt: text('sent_at').notNull(),
  },
  (table) => [
    uniqueIndex('messages_chat_source_idx').on(table.chatId, table.sourceMessageId),
    index('messages_chat_cursor_idx').on(table.chatId, table.id),
    index('messages_user_idx').on(table.userId),
    index('messages_import_match_idx').on(table.chatId, table.userId, table.sentAt),
  ],
);

export const chatParticipants = sqliteTable(
  'chat_participants',
  {
    chatId: text('chat_id')
      .notNull()
      .references(() => chats.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
  },
  (table) => [
    primaryKey({ columns: [table.chatId, table.userId] }),
    index('chat_participants_user_idx').on(table.userId),
  ],
);

export const messageReactions = sqliteTable(
  'message_reactions',
  {
    messageId: integer('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    emoji: text('emoji').notNull(),
    reactedAt: text('reacted_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.messageId, table.userId] }),
    index('message_reactions_user_idx').on(table.userId),
  ],
);
