CREATE TABLE `users` (
  `id` text PRIMARY KEY NOT NULL,
  `google_subject` text,
  `preferred_pseudo` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_google_subject_unique` ON `users` (`google_subject`);
--> statement-breakpoint
CREATE TABLE `user_aliases` (
  `chat_id` text NOT NULL,
  `pseudo` text NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`),
  PRIMARY KEY (`chat_id`, `pseudo`)
);
--> statement-breakpoint
CREATE INDEX `user_aliases_user_idx` ON `user_aliases` (`user_id`);
--> statement-breakpoint
CREATE TABLE `identity_backfill` AS
  SELECT `chat_id`, `author_id` AS `pseudo`, lower(hex(randomblob(16))) AS `user_id`
  FROM `messages`
  GROUP BY `chat_id`, `author_id`;
--> statement-breakpoint
INSERT INTO `users` (`id`) SELECT `user_id` FROM `identity_backfill`;
--> statement-breakpoint
INSERT INTO `user_aliases` (`chat_id`, `pseudo`, `user_id`)
  SELECT `chat_id`, `pseudo`, `user_id` FROM `identity_backfill`;
--> statement-breakpoint
DROP TABLE `identity_backfill`;
--> statement-breakpoint
CREATE TABLE `new_messages` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `chat_id` text NOT NULL,
  `source_message_id` text NOT NULL,
  `author_pseudo` text NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`),
  `body` text NOT NULL,
  `sent_at` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `new_messages` (`id`, `chat_id`, `source_message_id`, `author_pseudo`, `user_id`, `body`, `sent_at`)
  SELECT m.`id`, m.`chat_id`, m.`source_message_id`, m.`author_id`, a.`user_id`, m.`body`, m.`sent_at`
  FROM `messages` m JOIN `user_aliases` a ON a.`chat_id` = m.`chat_id` AND a.`pseudo` = m.`author_id`;
--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = 'new_messages';
--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`)
  SELECT 'new_messages', `seq` FROM `sqlite_sequence` WHERE `name` = 'messages';
--> statement-breakpoint
DROP TABLE `messages`;
--> statement-breakpoint
ALTER TABLE `new_messages` RENAME TO `messages`;
--> statement-breakpoint
CREATE UNIQUE INDEX `messages_chat_source_idx` ON `messages` (`chat_id`, `source_message_id`);
--> statement-breakpoint
CREATE INDEX `messages_chat_cursor_idx` ON `messages` (`chat_id`, `id`);
--> statement-breakpoint
CREATE INDEX `messages_user_idx` ON `messages` (`user_id`);
--> statement-breakpoint
CREATE TABLE `message_reactions` (
  `message_id` integer NOT NULL REFERENCES `messages`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`),
  `emoji` text NOT NULL,
  `reacted_at` text NOT NULL,
  PRIMARY KEY (`message_id`, `user_id`)
);
--> statement-breakpoint
CREATE INDEX `message_reactions_user_idx` ON `message_reactions` (`user_id`);
