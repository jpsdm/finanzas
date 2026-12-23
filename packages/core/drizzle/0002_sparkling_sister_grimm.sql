ALTER TABLE `categories` ADD `icon` text;--> statement-breakpoint
ALTER TABLE `connections` ADD `bank_name` text;--> statement-breakpoint
ALTER TABLE `connections` ADD `bank_logo` text;--> statement-breakpoint
ALTER TABLE `connections` ADD `bank_color` text;--> statement-breakpoint
ALTER TABLE `connections` ADD `bank_locked` integer DEFAULT false NOT NULL;