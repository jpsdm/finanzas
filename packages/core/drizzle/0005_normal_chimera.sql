ALTER TABLE `entries` ADD `salary_entry_id` integer REFERENCES entries(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `recurrences` ADD `salary` integer DEFAULT false NOT NULL;