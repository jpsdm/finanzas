CREATE TABLE `ai_categories` (
	`key` text NOT NULL,
	`type` text NOT NULL,
	`category_id` integer,
	`signature` text NOT NULL,
	PRIMARY KEY(`key`, `type`),
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
ALTER TABLE `entries` ADD `category_source` text;--> statement-breakpoint
ALTER TABLE `entries` ADD `category_set_at` text;--> statement-breakpoint
UPDATE `entries` SET `category_source` = 'user' WHERE `category_id` IS NOT NULL;
