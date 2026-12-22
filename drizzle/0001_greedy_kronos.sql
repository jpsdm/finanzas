CREATE TABLE `bills` (
	`pluggy_id` text PRIMARY KEY NOT NULL,
	`month` text,
	`checked_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `bank_transactions` ADD `is_payment` integer DEFAULT false NOT NULL;