DROP INDEX `users_google_subject_unique`;--> statement-breakpoint
DROP INDEX `users_google_email_unique`;--> statement-breakpoint
ALTER TABLE `users` ADD `spotify_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `users_spotify_id_unique` ON `users` (`spotify_id`);--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `google_subject`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `google_email`;