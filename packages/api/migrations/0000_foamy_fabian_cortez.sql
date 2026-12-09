CREATE TABLE `messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`chat_id` text NOT NULL,
	`source_message_id` text NOT NULL,
	`author_id` text NOT NULL,
	`body` text NOT NULL,
	`sent_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `messages_chat_source_idx` ON `messages` (`chat_id`,`source_message_id`);--> statement-breakpoint
CREATE INDEX `messages_chat_cursor_idx` ON `messages` (`chat_id`,`id`);