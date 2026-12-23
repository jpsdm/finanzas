ALTER TABLE `entries` ADD `pix_entry_id` integer REFERENCES entries(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `entries` ADD `pix_separate` integer DEFAULT false NOT NULL;