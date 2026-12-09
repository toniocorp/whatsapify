CREATE TABLE `chat_participants` (
	`chat_id` text NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`chat_id`, `user_id`),
	FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `chat_participants_user_idx` ON `chat_participants` (`user_id`);--> statement-breakpoint
CREATE TABLE `chats` (
	`id` text PRIMARY KEY NOT NULL,
	`whatsapp_id` text NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chats_whatsapp_id_unique` ON `chats` (`whatsapp_id`);--> statement-breakpoint
-- Preserve the existing chat keys. Deleted historical messages cannot be backfilled.
INSERT INTO `chats` (`id`, `whatsapp_id`, `name`)
  SELECT `chat_id`, `chat_id`, `chat_id` FROM (
    SELECT `chat_id` FROM `messages` UNION SELECT `chat_id` FROM `user_aliases`
  );
--> statement-breakpoint
INSERT INTO `chat_participants` (`chat_id`, `user_id`)
  SELECT DISTINCT `chat_id`, `user_id` FROM `messages`;
--> statement-breakpoint
-- Preserve reactions before rebuilding their parent table. D1 enforces foreign keys.
CREATE TABLE `chat_reactions_backfill` AS SELECT * FROM `message_reactions`;
--> statement-breakpoint
DROP TABLE `message_reactions`;--> statement-breakpoint
CREATE TABLE `__new_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`chat_id` text NOT NULL,
	`source_message_id` text NOT NULL,
	`author_pseudo` text NOT NULL,
	`user_id` text NOT NULL,
	`body` text NOT NULL,
	`sent_at` text NOT NULL,
	FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_messages`("id", "chat_id", "source_message_id", "author_pseudo", "user_id", "body", "sent_at") SELECT "id", "chat_id", "source_message_id", "author_pseudo", "user_id", "body", "sent_at" FROM `messages`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_messages';
--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`)
  SELECT '__new_messages', `seq` FROM `sqlite_sequence` WHERE `name` = 'messages';
--> statement-breakpoint
DROP TABLE `messages`;--> statement-breakpoint
ALTER TABLE `__new_messages` RENAME TO `messages`;--> statement-breakpoint
CREATE UNIQUE INDEX `messages_chat_source_idx` ON `messages` (`chat_id`,`source_message_id`);--> statement-breakpoint
CREATE INDEX `messages_chat_cursor_idx` ON `messages` (`chat_id`,`id`);--> statement-breakpoint
CREATE INDEX `messages_user_idx` ON `messages` (`user_id`);--> statement-breakpoint
CREATE INDEX `messages_import_match_idx` ON `messages` (`chat_id`,`user_id`,`sent_at`);--> statement-breakpoint
CREATE TABLE `__new_user_aliases` (
	`chat_id` text NOT NULL,
	`pseudo` text NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`chat_id`, `pseudo`),
	FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_user_aliases`("chat_id", "pseudo", "user_id") SELECT "chat_id", "pseudo", "user_id" FROM `user_aliases`;--> statement-breakpoint
DROP TABLE `user_aliases`;--> statement-breakpoint
ALTER TABLE `__new_user_aliases` RENAME TO `user_aliases`;--> statement-breakpoint
CREATE INDEX `user_aliases_user_idx` ON `user_aliases` (`user_id`);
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
--> statement-breakpoint
INSERT INTO `message_reactions` (`message_id`, `user_id`, `emoji`, `reacted_at`)
  SELECT `message_id`, `user_id`, `emoji`, `reacted_at` FROM `chat_reactions_backfill`;
--> statement-breakpoint
DROP TABLE `chat_reactions_backfill`;
--> statement-breakpoint
-- Record authors on every insert path. Participation survives message deletion.
CREATE TRIGGER `messages_record_participant` AFTER INSERT ON `messages`
BEGIN
  INSERT INTO `chat_participants` (`chat_id`, `user_id`)
    VALUES (NEW.`chat_id`, NEW.`user_id`)
    ON CONFLICT (`chat_id`, `user_id`) DO NOTHING;
END;
