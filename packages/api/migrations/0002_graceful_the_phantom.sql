ALTER TABLE `users` ADD `google_email` text;--> statement-breakpoint
CREATE UNIQUE INDEX `users_google_email_unique` ON `users` (`google_email`);