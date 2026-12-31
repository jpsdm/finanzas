// gerado por scripts/bundle-migrations.mjs: não edite
export const migrations = [
  {
    "tag": "0000_productive_scream",
    "when": 1797905448247,
    "statements": [
      "CREATE TABLE `accounts` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t`name` text NOT NULL,\n\t`kind` text NOT NULL,\n\t`color` text DEFAULT '#7c6cf0' NOT NULL,\n\t`opening_balance_cents` integer DEFAULT 0 NOT NULL,\n\t`closing_day` integer,\n\t`due_day` integer,\n\t`limit_cents` integer,\n\t`archived` integer DEFAULT false NOT NULL,\n\t`connection_id` integer,\n\t`pluggy_account_id` text,\n\t`number` text,\n\t`bank_balance_cents` integer,\n\tFOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE set null\n);\n",
      "\nCREATE UNIQUE INDEX `accounts_pluggy_account_id_unique` ON `accounts` (`pluggy_account_id`);",
      "\nCREATE TABLE `agenda_events` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t`title` text NOT NULL,\n\t`date` text NOT NULL,\n\t`done` integer DEFAULT false NOT NULL\n);\n",
      "\nCREATE TABLE `bank_transactions` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t`pluggy_id` text NOT NULL,\n\t`provider_id` text,\n\t`account_id` integer NOT NULL,\n\t`date` text NOT NULL,\n\t`amount_cents` integer NOT NULL,\n\t`description` text NOT NULL,\n\t`status` text NOT NULL,\n\t`installment_number` integer,\n\t`installment_total` integer,\n\t`entry_id` integer,\n\tFOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,\n\tFOREIGN KEY (`entry_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE set null\n);\n",
      "\nCREATE UNIQUE INDEX `bank_transactions_pluggy_id_unique` ON `bank_transactions` (`pluggy_id`);",
      "\nCREATE TABLE `budgets` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t`category_id` integer NOT NULL,\n\t`month` text NOT NULL,\n\t`limit_cents` integer NOT NULL,\n\tFOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE cascade\n);\n",
      "\nCREATE UNIQUE INDEX `budgets_category_month` ON `budgets` (`category_id`,`month`);",
      "\nCREATE TABLE `categories` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t`name` text NOT NULL,\n\t`type` text NOT NULL,\n\t`color` text DEFAULT '#7c6cf0' NOT NULL,\n\t`parent_id` integer,\n\t`archived` integer DEFAULT false NOT NULL\n);\n",
      "\nCREATE TABLE `connections` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t`item_id` text NOT NULL,\n\t`name` text NOT NULL,\n\t`status` text,\n\t`last_sync_at` text,\n\t`last_error` text\n);\n",
      "\nCREATE UNIQUE INDEX `connections_item_id_unique` ON `connections` (`item_id`);",
      "\nCREATE TABLE `entries` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t`type` text NOT NULL,\n\t`description` text NOT NULL,\n\t`amount_cents` integer NOT NULL,\n\t`date` text NOT NULL,\n\t`account_id` integer NOT NULL,\n\t`to_account_id` integer,\n\t`category_id` integer,\n\t`paid` integer DEFAULT false NOT NULL,\n\t`invoice_month` text,\n\t`group_id` text,\n\t`installment_number` integer,\n\t`installment_total` integer,\n\t`recurrence_id` integer,\n\t`occurrence_date` text,\n\t`notes` text,\n\t`source` text DEFAULT 'manual' NOT NULL,\n\tFOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,\n\tFOREIGN KEY (`to_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,\n\tFOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,\n\tFOREIGN KEY (`recurrence_id`) REFERENCES `recurrences`(`id`) ON UPDATE no action ON DELETE set null\n);\n",
      "\nCREATE UNIQUE INDEX `entries_occurrence` ON `entries` (`recurrence_id`,`occurrence_date`);",
      "\nCREATE TABLE `entry_tags` (\n\t`entry_id` integer NOT NULL,\n\t`tag_id` integer NOT NULL,\n\tPRIMARY KEY(`entry_id`, `tag_id`),\n\tFOREIGN KEY (`entry_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE cascade,\n\tFOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade\n);\n",
      "\nCREATE TABLE `people` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t`name` text NOT NULL\n);\n",
      "\nCREATE UNIQUE INDEX `people_name_unique` ON `people` (`name`);",
      "\nCREATE TABLE `reconciliations` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t`bank_transaction_id` integer NOT NULL,\n\t`entry_id` integer NOT NULL,\n\t`previous` text NOT NULL,\n\tFOREIGN KEY (`bank_transaction_id`) REFERENCES `bank_transactions`(`id`) ON UPDATE no action ON DELETE cascade,\n\tFOREIGN KEY (`entry_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE cascade\n);\n",
      "\nCREATE UNIQUE INDEX `reconciliations_bank_transaction_id_unique` ON `reconciliations` (`bank_transaction_id`);",
      "\nCREATE UNIQUE INDEX `reconciliations_entry_id_unique` ON `reconciliations` (`entry_id`);",
      "\nCREATE TABLE `recurrences` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t`type` text NOT NULL,\n\t`description` text NOT NULL,\n\t`amount_cents` integer NOT NULL,\n\t`account_id` integer NOT NULL,\n\t`to_account_id` integer,\n\t`category_id` integer,\n\t`frequency` text NOT NULL,\n\t`start_date` text NOT NULL,\n\t`end_date` text,\n\t`skipped_dates` text DEFAULT '[]' NOT NULL,\n\tFOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,\n\tFOREIGN KEY (`to_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,\n\tFOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null\n);\n",
      "\nCREATE TABLE `settlements` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t`share_id` integer NOT NULL,\n\t`amount_cents` integer NOT NULL,\n\t`date` text NOT NULL,\n\t`income_entry_id` integer,\n\tFOREIGN KEY (`share_id`) REFERENCES `shares`(`id`) ON UPDATE no action ON DELETE cascade,\n\tFOREIGN KEY (`income_entry_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE cascade\n);\n",
      "\nCREATE TABLE `shares` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t`entry_id` integer NOT NULL,\n\t`person_id` integer NOT NULL,\n\t`amount_cents` integer NOT NULL,\n\t`forgiven_cents` integer DEFAULT 0 NOT NULL,\n\tFOREIGN KEY (`entry_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE cascade,\n\tFOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade\n);\n",
      "\nCREATE TABLE `tags` (\n\t`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,\n\t`name` text NOT NULL\n);\n",
      "\nCREATE UNIQUE INDEX `tags_name_unique` ON `tags` (`name`);"
    ]
  },
  {
    "tag": "0001_greedy_kronos",
    "when": 1797905993106,
    "statements": [
      "CREATE TABLE `bills` (\n\t`pluggy_id` text PRIMARY KEY NOT NULL,\n\t`month` text,\n\t`checked_at` text NOT NULL\n);\n",
      "\nALTER TABLE `bank_transactions` ADD `is_payment` integer DEFAULT false NOT NULL;"
    ]
  },
  {
    "tag": "0002_sparkling_sister_grimm",
    "when": 1797906861213,
    "statements": [
      "ALTER TABLE `categories` ADD `icon` text;",
      "\nALTER TABLE `connections` ADD `bank_name` text;",
      "\nALTER TABLE `connections` ADD `bank_logo` text;",
      "\nALTER TABLE `connections` ADD `bank_color` text;",
      "\nALTER TABLE `connections` ADD `bank_locked` integer DEFAULT false NOT NULL;"
    ]
  },
  {
    "tag": "0003_rich_phil_sheldon",
    "when": 1797907986864,
    "statements": [
      "CREATE TABLE `ai_categories` (\n\t`key` text NOT NULL,\n\t`type` text NOT NULL,\n\t`category_id` integer,\n\t`signature` text NOT NULL,\n\tPRIMARY KEY(`key`, `type`),\n\tFOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null\n);\n",
      "\nALTER TABLE `entries` ADD `category_source` text;",
      "\nALTER TABLE `entries` ADD `category_set_at` text;",
      "\nUPDATE `entries` SET `category_source` = 'user' WHERE `category_id` IS NOT NULL;\n"
    ]
  },
  {
    "tag": "0004_bouncy_slipstream",
    "when": 1797909329735,
    "statements": [
      "ALTER TABLE `categories` ADD `system` text;"
    ]
  },
  {
    "tag": "0005_normal_chimera",
    "when": 1797911974801,
    "statements": [
      "ALTER TABLE `entries` ADD `salary_entry_id` integer REFERENCES entries(id) ON DELETE set null;",
      "\nALTER TABLE `recurrences` ADD `salary` integer DEFAULT false NOT NULL;"
    ]
  },
  {
    "tag": "0006_outstanding_payback",
    "when": 1797914204113,
    "statements": [
      "ALTER TABLE `bills` ADD `account_id` integer REFERENCES accounts(id) ON DELETE cascade;",
      "\nALTER TABLE `bills` ADD `total_cents` integer;"
    ]
  },
  {
    "tag": "0007_awesome_blonde_phantom",
    "when": 1797942357574,
    "statements": [
      "ALTER TABLE `entries` ADD `pix_entry_id` integer REFERENCES entries(id) ON DELETE set null;",
      "\nALTER TABLE `entries` ADD `pix_separate` integer DEFAULT false NOT NULL;"
    ]
  },
  {
    "tag": "0008_spotty_blob",
    "when": 1797947267385,
    "statements": [
      "CREATE TABLE `settings` (\n\t`key` text PRIMARY KEY NOT NULL,\n\t`value` text NOT NULL\n);\n"
    ]
  },
  {
    "tag": "0009_curved_vargas",
    "when": 1798642005623,
    "statements": [
      "ALTER TABLE `settlements` ADD `payer_id` integer REFERENCES people(id) ON DELETE set null;"
    ]
  }
];
