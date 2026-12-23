ALTER TABLE `bills` ADD `account_id` integer REFERENCES accounts(id) ON DELETE cascade;--> statement-breakpoint
ALTER TABLE `bills` ADD `total_cents` integer;